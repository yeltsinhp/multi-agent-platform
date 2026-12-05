import { config } from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import { afterAll, expect, it, vi } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { changeOrchestration, listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine } from "../fixtures/feedback-engine.ts";

config({ quiet: true });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
afterAll(() => db.$disconnect());
let cancellationEvidence: { executionState: string | null; reserved: number } | undefined;
async function evidence(name: string, data: unknown) {
  if (process.env.MAP_EXPORT_ORCHESTRATION_EVIDENCE !== "1") return;
  await mkdir("artifacts", { recursive: true });
  await writeFile(`artifacts/phase-07-${name}.json`, `${JSON.stringify({ source: "POSTGRES_SIMULATED_ENGINE", data }, null, 2)}\n`);
}

it("versiona y aprueba el plan exacto, reclama dos unidades y consolida publicaciones verificadas", async () => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db, 2, 0, { teamPerProject: true });
  try {
    const task = await fixture.task("Compatibilidad multiproyecto");
    const propose = { action: "propose", taskId: task.id, request: { description: "Analizar impacto del contrato declarado.",
      strategy: "HYBRID", budget: 6, priority: 3 } };
    const command = (request: unknown) => changeOrchestration(fixture.ownerId, fixture.workspaceId, request, db);
    const old = await command(propose);
    const draft = await command(propose);
    const draftDocument = planDocument.parse(draft.document);
    const plan = await command({ action: "revise", taskId: task.id, planId: draft.id, digest: draft.digest,
      units: [...draftDocument.units, { ...draftDocument.units[0]!, id: "independent-audit", objective: "Identificar límites del informe" }] });
    expect(plan.version).toBe(3);
    expect(plan.status).toBe("READY_FOR_APPROVAL");
    const document = planDocument.parse(plan.document);
    expect(document.units).toHaveLength(3);
    expect(document.pins).toHaveLength(4);
    const action = (action: string, planId = plan.id, digest = plan.digest) => ({ action, taskId: task.id, planId, digest });
    const start = { ...action("start"), machineId: fixture.machineId, consent: true };
    await expect(command(start)).rejects.toMatchObject({ status: 409 });
    await expect(command(action("approve", old.id, old.digest))).rejects.toMatchObject({ status: 409 });
    await expect(command(action("approve", plan.id, "invalid"))).rejects.toMatchObject({ status: 409 });
    await expect(changeOrchestration(fixture.memberId, fixture.workspaceId, action("approve"), db)).rejects.toMatchObject({ status: 403 });
    const approved = await command(action("approve"));
    await expect(db.orchestrationPlan.update({ where: { id: plan.id }, data: { document: {} } })).rejects.toThrow();
    await command(start);
    await command(start);
    const claims = await Promise.all(["a", "b", "c"].map((worker) => claimNextWorkerAnalysis(worker, db, fixture.machineId)));
    const active = claims.filter((claim) => claim !== null);
    expect(active).toHaveLength(2);
    expect(new Set(active.map(({ id }) => id)).size).toBe(2);
    const motions: string[] = [];
    const barrier = Promise.withResolvers<void>();
    const { engine } = mockFeedbackEngine(async (prompt) => {
      motions.push(prompt.context.responsibilities);
      if (prompt.context.responsibilities === "WORK") {
        if (motions.length === 2) barrier.resolve();
        await barrier.promise;
        return { content: "La evidencia solamente describe el contrato estático.", evidenceId: prompt.evidence.id, certainty: "OBSERVATION" };
      }
      expect(prompt.context.messages.map(({ id }) => id)).toContain(prompt.inputId);
      return fixtureReview(prompt, "APPROVED");
    });
    await Promise.all(active.map((claim) => runCollaboration({ claim, machineId: fixture.machineId, database: db, engine })));
    expect(motions.slice(0, 2)).toEqual(["WORK", "WORK"]);
    const remaining = await claimNextWorkerAnalysis("c", db, fixture.machineId);
    expect(remaining).not.toBeNull();
    expect(active.some(({ id }) => id === remaining?.id)).toBe(false);
    await runCollaboration({ claim: remaining!, machineId: fixture.machineId, database: db, engine });
    const [result] = await listOrchestration(fixture.memberId, fixture.workspaceId, task.id, db);
    expect(result).toMatchObject({ executionState: "COMPLETED", reserved: 6 });
    expect(result?.accepted.every(({ result, review }) => result && review)).toBe(true);
    expect(await claimNextWorkerAnalysis("c", db, fixture.machineId)).toBeNull();
    await evidence("plan-generation", { planId: plan.id, digest: plan.digest, document });
    await evidence("agent-selection", { pins: document.pins, units: document.units,
      participants: task.participants.map(({ id, projectId, role, manifestId, snapshot }) => ({ id, projectId, role, manifestId, snapshot })) });
    await evidence("plan-approval", { id: approved.id, version: approved.version, digest: approved.digest,
      approvedById: approved.approvedById, approvedAt: approved.approvedAt, previousVersionId: old.id });
    await evidence("scheduler-validation", { attemptedClaims: claims.length, successfulClaims: active.map(({ id }) => id),
      thirdClaimAfterRelease: remaining!.id, simulatedPromptKinds: motions, final: result?.executionState });
    await evidence("blackboard-integration", { execution: result, taskId: task.id });
    await evidence("security-validation", { memberApprovalDenied: true, stalePlanDenied: true,
      incorrectDigestDenied: true, startBeforeApprovalDenied: true, approvedDocumentImmutable: true });
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 25000);

it("un plan con presupuesto insuficiente permanece inválido y OWNER puede cancelar trabajos anclados", async () => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db, 2, 0, { teamPerProject: true });
  try {
    const task = await fixture.task("Cancelar sin ejecutar");
    const command = (raw: unknown) => changeOrchestration(fixture.ownerId, fixture.workspaceId, raw, db);
    const propose = (budget: number) => command({ action: "propose", taskId: task.id, request: {
      strategy: "PARALLEL", description: "Comparar evidencia de los dos proyectos.", budget,
    } });
    const invalid = await propose(2);
    expect(invalid).toMatchObject({ status: "INVALID", errors: ["PROMPT_BUDGET"] });
    await evidence("plan-validation", { id: invalid.id, status: invalid.status, errors: "errors" in invalid ? invalid.errors : [] });
    const plan = await propose(4);
    const identity = { taskId: task.id, planId: plan.id, digest: plan.digest };
    await command({ ...identity, action: "approve" });
    await command({ ...identity, action: "start", machineId: fixture.machineId, consent: true });
    await command({ ...identity, action: "cancel" });
    const [result] = await listOrchestration(fixture.memberId, fixture.workspaceId, task.id, db);
    expect(result).toMatchObject({ executionState: "CANCELLED", reserved: 0 });
    expect(result?.executions.map(({ status }) => status)).toEqual(["CANCELLED", "CANCELLED"]);
    expect(await claimNextWorkerAnalysis("cancelled", db, fixture.machineId)).toBeNull();
    cancellationEvidence = result;
    await evidence("recovery-cancellation", { cancellation: result, recovery: "NOT_EXECUTED_IN_THIS_CASE" });
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 20000);

it("reclama el sucesor después del veredicto y le entrega el resultado persistido", async () => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db);
  try {
    const task = await fixture.task("Una dependencia real en PostgreSQL");
    const command = (action: string, data: object) => changeOrchestration(fixture.ownerId, fixture.workspaceId,
      { action, taskId: task.id, ...data }, db);
    const proposal = await command("propose", { request: { strategy: "SEQUENTIAL", description: "Revisar y contrastar un formato.", budget: 4 } });
    const template = planDocument.parse(proposal.document).units[0]!;
    const plan = await command("revise", { planId: proposal.id, digest: proposal.digest, units: [
      template, { ...template, id: "follow-up", objective: "Contrastar el resultado previo", dependencies: [template.id] },
    ] });
    const identity = { planId: plan.id, digest: plan.digest };
    await command("approve", identity);
    await command("start", { ...identity, machineId: fixture.machineId, consent: true });
    const claim = await claimNextWorkerAnalysis("root", db, fixture.machineId);
    expect(claim).not.toBeNull();
    expect(await claimNextWorkerAnalysis("too-early", db, fixture.machineId)).toBeNull();
    let previous: string | undefined;
    const { engine } = mockFeedbackEngine((prompt) => {
      if (prompt.context.responsibilities === "VERIFY") return fixtureReview(prompt, "APPROVED");
      if (previous) expect(prompt.context.messages.some(({ id }) => id === previous)).toBe(true);
      return { content: "Resultado sintético respaldado.", evidenceId: prompt.evidence.id, certainty: "OBSERVATION" };
    });
    const run = (claim: NonNullable<Awaited<ReturnType<typeof claimNextWorkerAnalysis>>>) =>
      runCollaboration({ claim, machineId: fixture.machineId, database: db, engine });
    await run(claim!);
    previous = (await db.collaborationTurn.findFirstOrThrow({ where: { executionId: claim!.id, kind: "WORK" } })).resultId ?? undefined;
    expect(previous).toBeDefined();
    const successor = await claimNextWorkerAnalysis("successor", db, fixture.machineId);
    expect(successor?.id).not.toBe(claim!.id);
    await run(successor!);
    const [execution] = await listOrchestration(fixture.ownerId, fixture.workspaceId, task.id, db);
    expect(execution).toMatchObject({ executionState: "COMPLETED", reserved: 4 });
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 20000);

it("reconcilia un prompt incierto sin duplicarlo tras vencer el lease", async () => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db);
  try {
    const task = await fixture.task("Reconciliar solicitud incierta");
    const command = (action: string, data: object) => changeOrchestration(fixture.ownerId, fixture.workspaceId,
      { action, taskId: task.id, ...data }, db);
    const plan = await command("propose", { request: { strategy: "SEQUENTIAL", description: "Analizar un informe estático.", budget: 2 } });
    const identity = { planId: plan.id, digest: plan.digest };
    await command("approve", identity);
    await command("start", { ...identity, machineId: fixture.machineId, consent: true });
    const first = await claimNextWorkerAnalysis("before-failure", db, fixture.machineId);
    expect(first).not.toBeNull();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let prompts = 0;
    const { engine, stopped } = mockFeedbackEngine(async (prompt) => {
      prompts++;
      entered.resolve();
      await release.promise;
      return { content: "Respuesta válida pero tardía.", evidenceId: prompt.evidence.id, certainty: "OBSERVATION" };
    });
    const run = (claim: NonNullable<typeof first>) => runCollaboration({ claim, machineId: fixture.machineId, database: db, engine });
    const previous = run(first!);
    try {
      await Promise.race([entered.promise, previous.then(() => { throw new Error("NO_SIMULATED_PROMPT"); })]);
      await db.collaborationExecution.update({ where: { id: first!.id }, data: { leaseExpiresAt: new Date(0) } });
      const recovered = await claimNextWorkerAnalysis("replacement", db, fixture.machineId);
      expect(recovered?.id).toBe(first!.id);
      expect(recovered?.leaseToken).not.toBe(first!.leaseToken);
      await run(recovered!);
    } finally { release.resolve(); await previous; }
    expect(prompts).toBe(1);
    expect(stopped).toHaveLength(1);
    const result = await db.collaborationExecution.findUniqueOrThrow({ where: { id: first!.id }, include: { turns: true } });
    expect(result).toMatchObject({ status: "BLOCKED", modelRequestCount: 1, activeSessionId: null,
      errorCode: "MODEL_OUTCOME_UNCERTAIN", leaseToken: null });
    expect(result.turns[0]?.resultId).toBeNull();
    expect(result.turns[0]).toMatchObject({ status: "BLOCKED", errorCode: "MODEL_OUTCOME_UNCERTAIN", interruption: "CONFIRMED" });
    expect(await db.collaborationEntry.count({ where: { taskId: task.id, kind: "FINDING" } })).toBe(0);
    await evidence("recovery-cancellation", {
      cancellation: cancellationEvidence,
      recovery: { id: result.id, status: result.status, errorCode: result.errorCode, prompts, stopped: stopped.length,
        rejectedLateResult: true, leaseReleased: result.leaseToken === null },
    });
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 16000);
