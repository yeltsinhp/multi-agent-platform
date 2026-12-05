import { writeFile } from "node:fs/promises";
import { config } from "dotenv";
import { afterAll, beforeAll, expect, it } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import type { ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { changeTask } from "../../apps/web/lib/server/collaboration.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview as review, mockFeedbackEngine as mock, type FeedbackPrompt as Prompt } from "../fixtures/feedback-engine.ts";

config({ quiet: true });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
let fixture: Awaited<ReturnType<typeof setupFeedback>>;
const recoveryCases: unknown[] = [];
const revocationCases: unknown[] = [];
beforeAll(async () => { fixture = await setupFeedback(db); }, 20_000);
afterAll(async () => {
  if (process.env.MAP_EXPORT_FEEDBACK_EVIDENCE === "1") {
    await writeFile("artifacts/phase-06-1-recovery-evidence.json",
      `${JSON.stringify({ source: "POSTGRES_SIMULATED_ENGINE", data: recoveryCases[0], recoveredTurns: recoveryCases.slice(1) }, null, 2)}\n`);
    await writeFile("artifacts/phase-06-1-revocation-evidence.json",
      `${JSON.stringify({ source: "POSTGRES_SIMULATED_ENGINE", data: revocationCases[0], cases: revocationCases.slice(1) }, null, 2)}\n`);
  }
  if (fixture) await fixture.cleanup();
  await db.$disconnect();
});
async function run(id: string, engine: ExecutionEngine, afterClaim?: () => Promise<unknown>) {
  const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
  expect(claim?.id).toBe(id);
  await afterClaim?.();
  await runCollaboration({ claim: claim!, engine, database: db, machineId: fixture.machineId });
  return db.collaborationExecution.findUniqueOrThrow({ where: { id }, include: {
    turns: { orderBy: { position: "asc" }, include: { result: true } },
  } });
}

async function exportEvidence(name: string, data: unknown) {
  if (process.env.MAP_EXPORT_FEEDBACK_EVIDENCE === "1")
    await writeFile(`artifacts/phase-06-1-${name}.json`, `${JSON.stringify({ source: "POSTGRES_SIMULATED_ENGINE", data }, null, 2)}\n`);
}

it("persiste versión exacta, corrige y revisa de nuevo sin reutilizar una aprobación anterior", async () => {
  const task = await fixture.task("Ciclo determinista");
  const original = await task.publish("original", "Se comprobó en runtime que el campo puede perder sus ceros.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const { engine } = mock((prompt) => {
    if (prompt.context.responsibilities !== "CORRECT") return review(prompt, prompt.round === 0 ? "CHANGES_REQUESTED" : "APPROVED");
    expect(prompt.context.messages.map(({ id }) => id)).toContain(original.id);
    expect(prompt.context.messages.find(({ id }) => id === prompt.inputId)?.content).toContain("CHANGES_REQUESTED");
    return { originalId: original.id, feedbackId: prompt.inputId, evidenceId: prompt.evidence.id,
      content: "El contrato exige preservar los ceros iniciales; no se verificó runtime.", changes: "Se retiró la afirmación de ejecución." };
  });
  const final = await run(job.id, engine);
  expect(final.errorCode).toBeNull();
  expect(final.turns.map(({ kind }) => kind)).toEqual(["VERIFY", "CORRECT", "VERIFY"]);
  expect(final.turns.map(({ round }) => round)).toEqual([0, 1, 1]);
  expect(final.turns[2]?.inputId).toBe(final.turns[1]?.resultId);
  expect(new Set(final.turns.map(({ sessionId }) => sessionId)).size).toBe(3);
  expect(await db.collaborationReview.findFirst({ where: { originalId: original.id } })).toMatchObject({ status: "APPROVED", round: 1 });
  await exportEvidence("turn-state-machine", { originalId: original.id, executionId: final.id, turns: final.turns });
}, 20_000);

it("serializa decisiones incompatibles y exige aprobación separada de la recomendación", async () => {
  const task = await fixture.task("Conflicto concurrente");
  const proposals = await Promise.all([
    task.publish("a", "Conservar el cableado textual del campo catalogCode.", "DECISION", "string"),
    task.publish("b", "Convertir el campo catalogCode a entero en el mismo contrato.", "DECISION", "integer"),
  ]);
  const before = await db.collaborationDecision.findFirstOrThrow({ where: { taskId: task.id } });
  let conflict = await db.collaborationConflict.findFirstOrThrow({ where: { taskId: task.id } });
  await fixture.command({ action: "registerConflict", taskId: task.id, scopeKey: conflict.scopeKey,
    leftId: conflict.rightId, rightId: conflict.leftId, description: "Mismo conflicto registrado en orden inverso." });
  expect(await db.collaborationConflict.count({ where: { taskId: task.id } })).toBe(1);
  const { engine } = mock((prompt) => ({ publicationIds: prompt.publications, evidenceId: prompt.evidence.id,
    candidateId: proposals[0].id, reason: "Los tipos son excluyentes y la cadena conserva los ceros.",
    alternatives: ["Texto conserva los códigos.", "Entero pierde códigos y ceros."], constraintsSatisfied: true }));
  const job = await task.start("CONFLICT_REVIEW", conflict.id, 1);
  const final = await run(job.id, engine);
  expect(final.errorCode).toBeNull();
  conflict = await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } });
  expect(conflict.status).toBe("RESOLUTION_PROPOSED");
  expect((await db.collaborationDecision.findFirst({ where: { taskId: task.id } }))?.entryId).toBe(before.entryId);
  const cmd = { action: "resolveConflict", taskId: task.id, conflictId: conflict.id, proposalId: conflict.proposalId, approve: true };
  await expect(changeTask(fixture.memberId, fixture.workspaceId, cmd, db)).rejects.toMatchObject({ status: 403 });
  await fixture.command(cmd);
  await expect(fixture.command(cmd)).rejects.toMatchObject({ status: 409 });
  const effective = await db.collaborationDecision.findFirstOrThrow({ where: { taskId: task.id }, include: { entry: true } });
  expect(effective.entry.payload).toMatchObject({ supersedesId: before.entryId });
  expect(await db.collaborationEntry.count({ where: { taskId: task.id, id: { in: proposals.map(({ id }) => id) } } })).toBe(2);
  await exportEvidence("decision-conflicts", { proposals, before, conflict, effective, concurrentDecisions: 2 });
}, 20_000);

it.each([true, false])("revoca consentimiento durante una generación activa (confirmación %s)", async (confirm) => {
  const task = await fixture.task(`Revocación ${confirm}`);
  const original = await task.publish("original", "El contrato estático declara un campo de texto.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const entered = Promise.withResolvers<Prompt>();
  const late = Promise.withResolvers<unknown>();
  const { engine, stopped, active } = mock((prompt) => { entered.resolve(prompt); return late.promise; }, confirm);
  const running = run(job.id, engine);
  const prompt = await Promise.race([entered.promise, running.then(() => { throw new Error("No se inició el prompt"); })]);
  await fixture.command({ action: "revokeConsent", taskId: task.id, executionId: job.id });
  const final = await running;
  late.resolve(review(prompt, "APPROVED"));
  expect(final.turns[0]).toMatchObject({ status: "BLOCKED", resultId: null, errorCode: "AUTHORIZATION_REVOKED",
    interruption: confirm ? "CONFIRMED" : "UNCONFIRMED" });
  expect(final.leaseToken).toBeNull();
  expect(final.activeSessionId).toBe(confirm ? null : final.turns[0]?.sessionId);
  expect(stopped).toEqual(confirm ? [final.turns[0]?.sessionId] : []);
  expect(active.has("unrelated")).toBe(true);
  expect(await db.collaborationEntry.count({ where: { taskId: task.id } })).toBe(1);
  revocationCases.push({ originalId: original.id, executionId: job.id,
    status: final.status, turn: final.turns[0], activeSessionId: final.activeSessionId, leaseReleased: final.leaseToken === null,
    lateResultRejected: true, otherSessionUnaffected: true });
  if (!confirm) {
    const reclaimed = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    expect(reclaimed?.id).toBe(job.id);
    const reconciler = mock(() => { throw new Error("No debe enviarse otro prompt"); });
    await runCollaboration({ claim: reclaimed!, machineId: fixture.machineId, engine: reconciler.engine, database: db });
    const reconciled = await db.collaborationExecution.findUniqueOrThrow({ where: { id: job.id } });
    expect(reconciled).toMatchObject({ activeSessionId: null, modelRequestCount: 1, status: "BLOCKED" });
    expect(await renewLease(reclaimed!, fixture.workerId, db)).toBe(false);
    recoveryCases.push({ status: reconciled.status, executionId: reconciled.id,
      previousInterruption: final.turns[0]?.interruption, activeSessionId: reconciled.activeSessionId,
      modelRequestCount: reconciled.modelRequestCount, noNewPromptAfterRevocation: true });
  }
}, 15_000);

it("bloquea un resultado válido si la revocación queda confirmada en PostgreSQL antes de su commit", async () => {
  const task = await fixture.task("Revocación antes de persistir");
  const original = await task.publish("valid", "Solo hay evidencia declarativa del tipo cadena.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const { engine } = mock((prompt) => review(prompt, "APPROVED"));
  engine.observedRetries = async () => {
    await fixture.command({ action: "withdrawParticipant", taskId: task.id, participantId: task.verifierId });
    return 0;
  };
  const final = await run(job.id, engine);
  expect(final.turns[0]).toMatchObject({ resultId: null, status: "BLOCKED", errorCode: "AUTHORIZATION_REVOKED" });
  expect(await db.collaborationEntry.count({ where: { taskId: task.id } })).toBe(1);
}, 10_000);

it("serializa la publicación con una revocación de membresía que todavía mantiene su candado", async () => {
  const task = await fixture.task("Revocación concurrente con publicación");
  const original = await task.publish("original", "El documento declara un formato sintético.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 1);
  const membership = { workspaceId_userId: { workspaceId: fixture.workspaceId, userId: fixture.ownerId } };
  const entered = Promise.withResolvers<Prompt>();
  const late = Promise.withResolvers<unknown>();
  const readyToCommit = Promise.withResolvers<void>();
  const { engine } = mock((prompt) => { entered.resolve(prompt); return late.promise; });
  engine.observedRetries = async () => { readyToCommit.resolve(); return 0; };
  const running = run(job.id, engine);
  const prompt = await Promise.race([entered.promise, running.then(() => { throw new Error("No se inició el prompt"); })]);
  try {
    await db.$transaction(async (tx) => {
      await tx.workspaceMembership.update({ where: membership, data: { status: "INACTIVE" } });
      late.resolve(review(prompt, "APPROVED"));
      await readyToCommit.promise;
    });
    const blocked = await running;
    expect(blocked.turns[0]).toMatchObject({ status: "BLOCKED", resultId: null, errorCode: "AUTHORIZATION_REVOKED" });
    expect(await db.collaborationEntry.count({ where: { taskId: task.id } })).toBe(1);
    revocationCases.push({ resource: "CONCURRENT_COMMIT", executionId: job.id, resultId: null, originalRetained: true });
  } finally {
    late.resolve(review(prompt, "APPROVED"));
    await running;
    await db.workspaceMembership.update({ where: membership, data: { status: "ACTIVE" } });
  }
}, 10_000);

it("no entrega un prompt cuando el grant vence antes de comenzar", async () => {
  const task = await fixture.task("Grant vencido");
  const original = await task.publish("original", "Evidencia de prueba de autorización.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const { engine } = mock(() => { throw new Error("NO_PROMPT_EXPECTED"); });
  try {
    const final = await run(job.id, engine, () => db.projectAccessGrant.update({ where: { id: fixture.grant.id },
      data: { expiresAt: new Date(0) } }));
    expect(final).toMatchObject({ status: "BLOCKED", errorCode: "ACCESS_REVOKED", modelRequestCount: 0 });
  } finally {
    await db.projectAccessGrant.update({ where: { id: fixture.grant.id }, data: { expiresAt: null } });
  }
});

it.each(["CORRECT", "REVIEW_CORRECTION"])("reconcilia un lease vencido durante %s sin repetir un envío incierto", async (stage) => {
  const task = await fixture.task(`Recuperación ${stage}`);
  const original = await task.publish("original", "Resultado sintético con afirmación no respaldada.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  let interrupted = false;
  const { engine } = mock(async (prompt) => {
    const correction = prompt.context.responsibilities === "CORRECT";
    if (!interrupted && (stage === "CORRECT" ? correction : !correction && prompt.round > 0)) {
      interrupted = true;
      await db.collaborationExecution.update({ where: { id: job.id }, data: { leaseExpiresAt: new Date(0) } });
      throw new Error("SIMULATED_WORKER_FAILURE");
    }
    return correction
      ? { originalId: original.id, feedbackId: prompt.inputId, evidenceId: prompt.evidence.id,
        content: "El dato proviene del contrato estático.", changes: "Se corrigió el origen del dato." }
      : review(prompt, prompt.round === 0 ? "CHANGES_REQUESTED" : "APPROVED");
  });
  const paused = await run(job.id, engine);
  const completed = paused.turns.filter(({ status }) => status === "COMPLETED");
  expect(completed).toHaveLength(stage === "CORRECT" ? 1 : 2);
  const final = await run(job.id, engine);
  expect(final).toMatchObject({ status: "BLOCKED", errorCode: "MODEL_OUTCOME_UNCERTAIN",
    activeSessionId: null, modelRequestCount: completed.length + 1 });
  expect(final.turns.slice(0, completed.length).map(({ resultId }) => resultId)).toEqual(completed.map(({ resultId }) => resultId));
  recoveryCases.push({ stage, executionId: job.id, acceptedBefore: completed.map(({ resultId }) => resultId),
    acceptedAfter: final.turns.map(({ resultId }) => resultId), status: final.status, modelRequestCount: final.modelRequestCount });
}, 18_000);

it("rechaza estructura inválida sin convertirla en una ronda semántica", async () => {
  const task = await fixture.task("Contrato de salida inválido");
  const original = await task.publish("original", "El catálogo define un código de texto.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const { engine } = mock((prompt) => ({ ...review(prompt, "APPROVED"), verdict: null }));
  const final = await run(job.id, engine);
  expect(final).toMatchObject({ status: "BLOCKED", errorCode: "MODEL_STRUCTURE_INVALID" });
  expect(final.turns).toHaveLength(1);
  expect(final.turns[0]).toMatchObject({ round: 0, resultId: null });
});

it("rechaza el ciclo después de dos correcciones semánticas insuficientes", async () => {
  const task = await fixture.task("Límite de correcciones");
  const original = await task.publish("original", "Resultado sintético que atribuye evidencia de ejecución.");
  const job = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const { engine } = mock((prompt) => prompt.context.responsibilities === "CORRECT"
    ? { originalId: original.id, feedbackId: prompt.inputId, evidenceId: prompt.evidence.id,
      content: "Se afirma sin respaldo que hubo ejecución.", changes: "Se cambió el encabezado, no la conclusión." }
    : review(prompt, "CHANGES_REQUESTED"));
  const final = await run(job.id, engine);
  expect(final.turns.map(({ round }) => round)).toEqual([0, 1, 1, 2, 2]);
  expect(final.modelRequestCount).toBe(5);
  expect(await db.collaborationReview.findFirst({ where: { originalId: original.id } })).toMatchObject({ status: "REJECTED", round: 2 });
}, 20_000);

it("aprueba directamente un original vigente y deja intacto un conflicto de otra clave", async () => {
  const task = await fixture.task("Decisión independiente");
  const alternatives = await Promise.all([
    task.publish("a", "Una opción como texto.", "PROPOSAL", "string"),
    task.publish("b", "Una opción como entero.", "PROPOSAL", "integer"),
  ]);
  expect(await db.collaborationConflict.count({ where: { taskId: task.id } })).toBe(0);
  await fixture.command({ action: "registerConflict", taskId: task.id, scopeKey: "catalog-code.wire-type",
    leftId: alternatives[0]!.id, rightId: alternatives[1]!.id, description: "Contradicción explícita documentada por el responsable." });
  const blocked = await task.start("SEMANTIC_REVIEW", alternatives[0]!.id, 1);
  const { engine } = mock((prompt) => review(prompt, "APPROVED"));
  expect(await run(blocked.id, engine)).toMatchObject({ errorCode: "UNRESOLVED_DECISION", modelRequestCount: 0 });
  const independent = await task.publish("independent", "El documento es una fuente estática de requisitos.");
  const approved = await run((await task.start("SEMANTIC_REVIEW", independent.id, 1)).id, engine);
  expect(approved.turns[0]?.result?.payload).toMatchObject({ verdict: "APPROVED" });
  expect(approved.turns).toHaveLength(1);
  expect(await db.collaborationConflict.findFirst({ where: { taskId: task.id } })).toMatchObject({ status: "OPEN" });
}, 10_000);

it.each(["MEMBERSHIP", "WORKSPACE", "PROJECT", "TASK", "ASSIGNMENT", "GRANT"] as const)(
  "interrumpe el turno propio cuando se revoca %s durante la generación", async (resource) => {
    const task = await fixture.task(`Revocación efectiva ${resource}`);
    const original = await task.publish("original", "Una entrada controlada para verificar autorización local.");
    const job = await task.start("SEMANTIC_REVIEW", original.id, 1);
    const participant = await db.collaborationParticipant.findUniqueOrThrow({ where: { id: task.verifierId } });
    const membership = { workspaceId_userId: { workspaceId: fixture.workspaceId, userId: fixture.ownerId } };
    const toggle = (valid: boolean) => {
      const status = valid ? "ACTIVE" : "ARCHIVED";
      const archivedAt = valid ? null : new Date();
      switch (resource) {
        case "MEMBERSHIP": return db.workspaceMembership.update({ where: membership,
          data: { status: valid ? "ACTIVE" : "INACTIVE" } });
        case "WORKSPACE": return db.workspace.update({ where: { id: fixture.workspaceId }, data: { status, archivedAt } });
        case "PROJECT": return db.project.update({ where: { id: participant.projectId }, data: { status, archivedAt } });
        case "TASK": return db.collaborationTask.update({ where: { id: task.id }, data: { status: valid ? "READY" : "ARCHIVED", archivedAt } });
        case "ASSIGNMENT": return db.specialistAssignment.update({ where: { id: participant.assignmentId }, data: { enabled: valid } });
        case "GRANT": return db.projectAccessGrant.update({ where: { id: fixture.grant.id }, data: { allowAiProcessing: valid } });
      }
    };
    const entered = Promise.withResolvers<Prompt>();
    const late = Promise.withResolvers<unknown>();
    const { engine, stopped } = mock((prompt) => { entered.resolve(prompt); return late.promise; });
    const running = run(job.id, engine);
    const prompt = await Promise.race([entered.promise, running.then(() => { throw new Error("No se inició el prompt"); })]);
    try {
      await toggle(false);
      const blocked = await running;
      expect(blocked).toMatchObject({ status: "BLOCKED", leaseToken: null, activeSessionId: null });
      expect(blocked.turns[0]).toMatchObject({ interruption: "CONFIRMED", resultId: null });
      expect(stopped).toEqual([blocked.turns[0]!.sessionId]);
      expect(await db.collaborationEntry.count({ where: { taskId: task.id } })).toBe(1);
      revocationCases.push({ resource, executionId: blocked.id, resultId: blocked.turns[0]?.resultId,
        interruption: blocked.turns[0]?.interruption, reason: blocked.errorCode, originalRetained: true });
    } finally {
      late.resolve(review(prompt, "APPROVED"));
      await running;
      await toggle(true);
    }
  }, 12_000);
