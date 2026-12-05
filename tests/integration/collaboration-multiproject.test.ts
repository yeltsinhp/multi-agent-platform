import { writeFile } from "node:fs/promises";
import { config } from "dotenv";
import { afterAll, beforeAll, expect, it } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { getTask } from "../../apps/web/lib/server/collaboration.ts";
import { changeTask } from "../../apps/web/lib/server/collaboration.ts";
import { conflictMembers } from "../../apps/web/lib/server/collaboration-decisions.ts";
import { readHistoricalTurns } from "../../apps/web/lib/server/collaboration-turns.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine, type FeedbackPrompt } from "../fixtures/feedback-engine.ts";

config({ quiet: true });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
let fixture: Awaited<ReturnType<typeof setupFeedback>>;
const security: Record<string, unknown> = {};
beforeAll(async () => { fixture = await setupFeedback(db, 3); }, 20000);
afterAll(async () => {
  if (fixture) await fixture.cleanup();
  await db.$disconnect();
  await artifact("regression-security", security, "POSTGRES_SIMULATED_ENGINE");
});

async function artifact(name: string, data: unknown, source = "POSTGRES_TEST") {
  if (process.env.MAP_EXPORT_MULTIPROJECT_EVIDENCE === "1")
    await writeFile(`artifacts/phase-06-2-${name}.json`, `${JSON.stringify({ source, data }, null, 2)}\n`);
}
async function run(jobId: string, engine: ReturnType<typeof mockFeedbackEngine>["engine"]) {
  const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
  expect(claim?.id).toBe(jobId);
  await runCollaboration({ claim: claim!, database: db, machineId: fixture.machineId, engine });
  return db.collaborationExecution.findUniqueOrThrow({ where: { id: jobId }, include: {
    turns: { orderBy: { position: "asc" }, include: { result: true } },
  } });
}

it("transfiere feedback autorizado entre dos proyectos y excluye el tercero", async () => {
  const task = await fixture.task("Transferencia explícita");
  const original = await task.publish("original", "El productor propone eliminar ceros; el consumidor no depende del formato.");
  await task.share(task.verifierId, fixture.evidence.id);
  await task.share(task.responsibleId, fixture.extraEvidence[0]!.id);
  const job = await task.startMulti(original.id);
  const engine = mockFeedbackEngine(async (prompt) => {
    if (prompt.context.responsibilities !== "CORRECT") return fixtureReview(prompt, prompt.round === 0 ? "CHANGES_REQUESTED" : "APPROVED");
    return { originalId: original.id, feedbackId: prompt.inputId, evidenceId: prompt.evidence.id,
      content: "El consumidor requiere texto y debe conservar los ceros.", changes: "Se preservó la representación del contrato." };
  }).engine;
  const result = await run(job.id, engine);
  expect(result.errorCode).toBeNull();
  expect(result.turns[0]?.status).toBe("COMPLETED");
  expect(result.turns[1]?.attempt).toBe(1);
  expect(result.turns.map(({ round }) => round)).toEqual([0, 1, 1]);
  expect(result.turns[2]?.inputId).toBe(result.turns[1]?.resultId);
  const encoded = JSON.stringify(result.turns.map(({ context }) => context));
  expect(encoded).not.toContain(fixture.extraEvidence[1]!.id);
  const owner = await getTask(fixture.ownerId, fixture.workspaceId, task.id, db);
  const member = await getTask(fixture.memberId, fixture.workspaceId, task.id, db);
  expect(owner.evidenceShares).toHaveLength(2);
  expect(member.evidenceShares).toEqual([]);
  await expect(changeTask(fixture.memberId, fixture.workspaceId, { action: "shareEvidence", taskId: task.id,
    participantId: task.verifierId, evidenceId: fixture.evidence.id }, db)).rejects.toMatchObject({ status: 403 });
  expect(new Set(owner.turns.map(({ projectId }) => projectId)).size).toBe(2);
  await artifact("multiproject-collaboration", { taskId: task.id, projects: fixture.projects.map(({ id, name }) => ({ id, name })),
    participants: owner.task.projects.flatMap(({ participants }) => participants), turns: owner.turns }, "POSTGRES_SIMULATED_ENGINE");
  await artifact("multiproject-feedback", { original, result: result.turns, executionId: result.id }, "POSTGRES_SIMULATED_ENGINE");
  await artifact("orchestrator-contracts", { turns: owner.turns, decisions: owner.decisions, reviews: owner.reviews,
    execution: { id: result.id, status: result.status, promptsReserved: result.modelRequestCount } });
}, 15000);

it("rechaza evidencia ajena y descarta una respuesta tardía al retirar la autorización", async () => {
  const unshared = await fixture.task("Sin autorización cruzada");
  const original = await unshared.publish("original", "Declaración estática del productor.");
  const failed = await run((await unshared.startMulti(original.id)).id, mockFeedbackEngine(() => {
    throw new Error("PROMPT_NOT_EXPECTED");
  }).engine);
  expect(failed).toMatchObject({ errorCode: "EVIDENCE_SHARE_REQUIRED", modelRequestCount: 0 });
  const task = await fixture.task("Retiro de evidencia");
  const target = await task.publish("original", "Declaración estática del productor.");
  await task.share(task.verifierId, fixture.evidence.id);
  await task.share(task.responsibleId, fixture.extraEvidence[0]!.id);
  const job = await task.startMulti(target.id);
  const entered = Promise.withResolvers<FeedbackPrompt>();
  const late = Promise.withResolvers<unknown>();
  const { engine, active, stopped } = mockFeedbackEngine((prompt) => { entered.resolve(prompt); return late.promise; });
  const running = run(job.id, engine);
  const args = await Promise.race([entered.promise, running.then(() => { throw new Error("PROMPT_NOT_STARTED"); })]);
  await task.share(task.verifierId, fixture.evidence.id, true);
  const final = await running;
  late.resolve(fixtureReview(args, "APPROVED"));
  expect(final.turns[0]).toMatchObject({ status: "BLOCKED", resultId: null, interruption: "CONFIRMED" });
  expect(stopped).toEqual([final.turns[0]?.sessionId]);
  expect(active.has("unrelated")).toBe(true);
  await artifact("context-authorization", { denied: failed.errorCode, reservations: failed.modelRequestCount,
    grantRevoked: true, finalTurn: final.turns[0], unrelatedSessionUnaffected: true }, "POSTGRES_SIMULATED_ENGINE");
  Object.assign(security, { lateResultRejected: final.turns[0]?.resultId === null, unrelatedSessionUnaffected: true,
    sourceProjectId: fixture.projects[0]!.id, recipientProjectId: fixture.projects[1]!.id });
}, 20000);

it.each([0, 1])("detiene trabajo autorizado cuando se archiva el proyecto %s", async (index) => {
  const task = await fixture.task(`Revocación multiproyecto ${index}`);
  const original = await task.publish("original", "El resultado describe el contrato estático.");
  await task.share(task.verifierId, fixture.evidence.id);
  await task.share(task.responsibleId, fixture.extraEvidence[0]!.id);
  const entered = Promise.withResolvers<FeedbackPrompt>();
  const late = Promise.withResolvers<unknown>();
  const { engine } = mockFeedbackEngine((prompt) => { entered.resolve(prompt); return late.promise; });
  const job = await task.startMulti(original.id);
  const running = run(job.id, engine);
  const prompt = await Promise.race([entered.promise, running.then(() => { throw new Error("PROMPT_NOT_STARTED"); })]);
  const where = { id: fixture.projects[index]!.id };
  try {
    await db.project.update({ where, data: { status: "ARCHIVED", archivedAt: new Date() } });
    const result = await running;
    expect(result).toMatchObject({ errorCode: "ACCESS_REVOKED", activeSessionId: null, leaseToken: null });
    expect(result.turns[0]?.resultId).toBeNull();
    security[index === 0 ? "sourceArchiveBlocked" : "recipientArchiveBlocked"] = true;
  } finally {
    late.resolve(fixtureReview(prompt, "APPROVED"));
    await running;
    await db.project.update({ where, data: { status: "ACTIVE", archivedAt: null } });
  }
}, 10000);

it("conserva cuatro decisiones concurrentes en un conjunto versionado", async () => {
  const task = await fixture.task("Conflicto versionado");
  const publications = await Promise.all(["string", "integer", "array", "record"].map((option) =>
    task.publish(option, `Formato exclusivo ${option}.`, "DECISION", option)));
  const rows = await db.collaborationConflict.findMany({ where: { taskId: task.id } });
  expect(rows).toHaveLength(1);
  const conflict = rows[0]!;
  expect(conflict.revision).toBe(3);
  expect(conflictMembers(conflict).ids).toEqual(publications.map(({ id }) => id).sort());
  expect(publications.map(({ sequence }) => sequence).sort()).toEqual([1, 2, 3, 4]);
  const effective = await db.collaborationDecision.findFirstOrThrow({ where: { taskId: task.id } });
  await artifact("conflict-concurrency", { conflict, publications, effective });
  // Las entradas fijadas de ambos proyectos se autorizan para el verificador.
  await task.share(task.verifierId, fixture.evidence.id);
  const engine = mockFeedbackEngine((prompt) => ({
    publicationIds: prompt.publications, evidenceId: prompt.evidence.id, candidateId: publications[0]!.id,
    reason: "La representación textual conserva ceros y letras.", alternatives: ["Formato textual", "Opciones no textuales"],
    constraintsSatisfied: true,
  })).engine;
  const result = await run((await task.start("CONFLICT_REVIEW", conflict.id, 1)).id, engine);
  expect(result.status).toBe("COMPLETED");
  const proposed = await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } });
  expect(proposed.status).toBe("RESOLUTION_PROPOSED");
  const newOption = await task.publish("bool", "Exigir un booleano.", "PROPOSAL", "bool");
  await fixture.command({ action: "registerConflict", taskId: task.id, scopeKey: conflict.scopeKey,
    leftId: publications[0]!.id, rightId: newOption.id, description: "La opción adicional no preserva los valores." });
  const resolution = (proposalId: string | null) => fixture.command({ action: "resolveConflict", taskId: task.id,
    conflictId: conflict.id, approve: true, proposalId });
  await expect(resolution(proposed.proposalId)).rejects.toMatchObject({ status: 409 });
  const second = await run((await task.start("CONFLICT_REVIEW", conflict.id, 1)).id, engine);
  expect(second.status).toBe("COMPLETED");
  const revised = await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } });
  expect(revised.revision).toBe(4);
  await resolution(revised.proposalId);
  const final = await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } });
  expect(final.status).toBe("RESOLVED");
  await artifact("multiple-conflicts", { oldProposalId: proposed.proposalId, newProposalId: revised.proposalId,
    staleRejected: true, members: conflictMembers(final).ids, final }, "POSTGRES_SIMULATED_ENGINE");
}, 20000);

it("proyecta los checkpoints reales conservados sin inventar datos y bloquea una recuperación incompleta", async () => {
  const { readFile } = await import("node:fs/promises");
  const saved = JSON.parse(await readFile("artifacts/phase-06-sequential-collaboration.json", "utf8"));
  const entries = saved.entries.map((entry: { createdAt: string }) => ({ ...entry, createdAt: new Date(entry.createdAt) }));
  const execution = { id: saved.executionId, checkpoint: saved.checkpoint };
  const complete = readHistoricalTurns(execution, entries, saved.participants);
  const incomplete = readHistoricalTurns(execution, [], saved.participants);
  expect(complete.recoverable).toBe(true);
  expect(complete.turns.map(({ sessionId }) => sessionId)).toEqual(saved.checkpoint.map(({ sessionId }: { sessionId: string }) => sessionId));
  expect(complete.turns.every(({ startedAt, source }) => startedAt === null && source === "HISTORICAL_CHECKPOINT")).toBe(true);
  expect(incomplete.reason).toBe("HISTORICAL_CHECKPOINT_INCOMPLETE");
  const task = await fixture.task("Reanudación histórica incompleta");
  const board = await db.collaborationBoard.findUniqueOrThrow({ where: { taskId: task.id }, include: { task: true } });
  const snapshot = { participants: [task.responsibleId, task.responsibleId, task.verifierId], mode: "SEQUENTIAL",
    evidenceId: fixture.evidence.id, marker: "BB-123456789abc", objective: board.task.objective, criteria: board.task.criteria };
  const checkpoint = [{ turn: 0, entryId: "test-missing-entry" }];
  const job = await db.collaborationExecution.create({ data: { workspaceId: fixture.workspaceId,
    taskId: task.id, boardId: board.id, machineId: fixture.machineId, requestedById: fixture.ownerId,
    consentAt: new Date(), snapshot, snapshotDigest: digest(snapshot), checkpoint } });
  const blocked = await run(job.id, mockFeedbackEngine(() => { throw new Error("PROMPT_NOT_EXPECTED"); }).engine);
  expect(blocked).toMatchObject({ status: "BLOCKED", errorCode: "HISTORICAL_CHECKPOINT_INCOMPLETE", modelRequestCount: 0, checkpoint });
  await artifact("historical-turn-compatibility", { complete, incomplete, blocked: {
    source: "POSTGRES_SIMULATED_ENGINE", executionId: blocked.id, errorCode: blocked.errorCode,
    modelRequestCount: blocked.modelRequestCount, checkpoint: blocked.checkpoint,
  } }, "HISTORICAL_ARTIFACT_PROJECTION");
});

it("proyecta un informe de impacto sobre fuentes autorizadas y excluye la rama ajena", async () => {
  const task = await fixture.task("Impacto autorizado");
  const original = await task.publish("original", "El contrato tiene consumidores declarados.");
  await task.share(task.verifierId, fixture.evidence.id);
  const ecosystem = await db.ecosystem.findUniqueOrThrow({ where: { id: fixture.ecosystem.id } });
  const rows = [fixture.evidence, ...fixture.extraEvidence];
  const reports = fixture.projects.map(({ id }, index) => ({ nodeId: `node-${index}`, projectId: id, analysisId: rows[index]!.analysisId }));
  const snapshot = { reports, edges: [1, 2].map((index) => ({
    id: `edge-${index}`, consumerId: `node-${index}`, providerId: "node-0", review: "CONFIRMED", outdated: false,
    evidence: [{ id: rows[index]!.id, digest: rows[index]!.digest }],
  })) };
  const result = { outputGraphVersion: ecosystem.graphVersion, confirmedImpact: [{ paths: [["node-0", "node-1"], ["node-0", "node-2"]] }] };
  const report = await db.ecosystemAnalysis.create({ data: { workspaceId: fixture.workspaceId, ecosystemId: ecosystem.id,
    requestedById: fixture.ownerId, graphVersion: ecosystem.graphVersion, inputHash: digest(snapshot), mode: "LOCAL_INVENTORY",
    kind: "IMPACT", status: "COMPLETED", snapshot, result, request: {} } });
  const engine = mockFeedbackEngine((prompt) => {
    expect(prompt).toHaveProperty("ecosystem.0.observations.confirmedImpact", [[fixture.projects[0]!.id, fixture.projects[1]!.id]]);
    expect(JSON.stringify(prompt)).not.toContain(fixture.projects[2]!.id);
    return fixtureReview(prompt, "APPROVED");
  }).engine;
  const runResult = await run((await task.startMulti(original.id, [{ id: report.id, digest: digest([snapshot, result]) }])).id, engine);
  expect(runResult.status).toBe("COMPLETED");
  expect(runResult.turns[0]?.result?.evidence).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: "ECOSYSTEM_REPORT", id: report.id }),
  ]));
  security.ecosystemProjection = { reportId: report.id, graphVersion: ecosystem.graphVersion,
    excludedProjectId: fixture.projects[2]!.id, context: runResult.turns[0]?.context };
}, 10000);
