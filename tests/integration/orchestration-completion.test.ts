import { mkdir, readFile, writeFile } from "node:fs/promises";
import { config } from "dotenv";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { changeOrchestration, listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument, type WorkUnit } from "../../apps/web/lib/server/orchestration-plan.ts";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine, type FeedbackPrompt } from "../fixtures/feedback-engine.ts";

config({ quiet: true });
const testUrl = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
const db = createPrismaClient(testUrl);
const revoker = createPrismaClient(testUrl);
const races: object[] = [];
afterAll(async () => {
  if (races.length) await artifact("revocation-races", races);
  vi.unstubAllEnvs();
  await db.$disconnect();
  await revoker.$disconnect();
});
beforeEach(() => { vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1"); });

async function artifact(name: string, data: unknown) {
  if (process.env.MAP_EXPORT_COMPLETION_EVIDENCE !== "1") return;
  await mkdir("artifacts", { recursive: true });
  await writeFile(`artifacts/phase-07-2-${name}.json`, `${JSON.stringify({ source: "POSTGRES_SIMULATED_ENGINE", data }, null, 2)}\n`);
}

const finding = (prompt: FeedbackPrompt) => ({ content: "El campo debe conservar su representación de texto según el contrato estático.",
  certainty: "OBSERVATION", evidenceId: prompt.evidence.id });
const answer = (prompt: FeedbackPrompt) => prompt.context.responsibilities === "VERIFY" ? fixtureReview(prompt, "APPROVED") : finding(prompt);
type Engine = ReturnType<typeof mockFeedbackEngine>["engine"];

async function setup(budget: number, shape?: (base: WorkUnit) => WorkUnit[], requirements: object[] = [],
  beforeStart?: (fixture: Awaited<ReturnType<typeof setupFeedback>>, task: Awaited<ReturnType<Awaited<ReturnType<typeof setupFeedback>>["task"]>>) => Promise<void>) {
  const fixture = await setupFeedback(db);
  try {
    const task = await fixture.task("Criterios y cierre");
    const command = (action: string, args: object = {}, userId = fixture.ownerId) =>
      changeOrchestration(userId, fixture.workspaceId, { taskId: task.id, action, ...args }, db);
    const proposal = await command("propose", { request: { description: "Evaluar el contrato sintético.", strategy: "HYBRID",
      budget, criterionRequirements: requirements } });
    const document = planDocument.parse(proposal.document);
    const plan = shape ? await command("revise", { planId: proposal.id, digest: proposal.digest, units: shape(document.units[0]!) }) : proposal;
    expect(plan.status).toBe("READY_FOR_APPROVAL");
    const identity = { planId: plan.id, digest: plan.digest };
    await command("approve", identity);
    await beforeStart?.(fixture, task);
    await command("start", { ...identity, machineId: fixture.machineId, consent: true });
    const claim = () => claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    const read = async () => (await listOrchestration(fixture.memberId, fixture.workspaceId, task.id, db))[0]!;
    const run = async (engine: Engine, owned?: Awaited<ReturnType<typeof claim>>) => {
      const job = owned ?? await claim();
      if (!job) throw new Error("No se reclamó la unidad");
      await runCollaboration({ claim: job, machineId: fixture.machineId, database: db, engine });
      return job.id;
    };
    return { fixture, task, plan, identity, command, claim, read, run };
  } catch (error) { await fixture.cleanup(); throw error; }
}

it("consolida los criterios individualmente y una aprobación general no satisface runtime", async () => {
  const runtime = "Demostrar compatibilidad en ejecución.";
  const optional = "Incluir una propuesta adicional.";
  const missing = "Describir una alternativa adicional.";
  const work = await setup(2, undefined, [
    { description: runtime, required: true, evidenceType: "RUNTIME" },
    { description: optional, required: false, evidenceType: "PROPOSAL" },
    { description: missing, required: false, evidenceType: "STATIC" },
  ]);
  try {
    const { engine } = mockFeedbackEngine((prompt) => {
      if (prompt.context.responsibilities !== "VERIFY") return finding(prompt);
      const review = fixtureReview(prompt, "APPROVED");
      return { ...review, evaluations: review.evaluations?.filter(({ criterionId }) =>
        prompt.acceptanceCriteria!.find(({ id }) => id === criterionId)?.description !== missing)
        .map((item) => prompt.acceptanceCriteria!.find(({ id }) => id === item.criterionId)?.description === optional
          ? { ...item, status: "NOT_SATISFIED", reason: "El resultado no incluye la propuesta adicional." } : item) };
    });
    await work.run(engine);
    const result = await work.read();
    expect(result).toMatchObject({ executionState: "PARTIAL", reserved: 2 });
    expect(result.synthesis).toMatchObject({ outcome: "PARTIAL", criteriaPending: [runtime],
      criteria: expect.arrayContaining([
        expect.objectContaining({ description: runtime, status: "INSUFFICIENT_EVIDENCE" }),
        expect.objectContaining({ description: optional, status: "NOT_SATISFIED" }),
        expect.objectContaining({ description: missing, status: "PENDING" }),
        expect.objectContaining({ status: "SATISFIED", required: true }),
      ]) });
    expect(result.accepted).toHaveLength(1);
    await expect(work.fixture.command({ action: "transition", taskId: work.task.id, status: "IN_REVIEW" })).resolves.toBeDefined();
    await expect(work.fixture.command({ action: "transition", taskId: work.task.id, status: "COMPLETED" }))
      .rejects.toThrow("criterios obligatorios pendientes");
    await artifact("acceptance-criteria", { planId: result.id, version: result.version, accepted: result.accepted, synthesis: result.synthesis });
  } finally { await work.fixture.cleanup(); }
}, 20000);

it("preserva el límite histórico, propaga el bloqueo y deja terminar una rama independiente", async () => {
  const history = JSON.parse(await readFile("artifacts/phase-07-1-dependent-unit-transfer.json", "utf8")).previousAttempt;
  const limit: number = history.plan.document.units[0].promptLimit;
  const work = await setup(8, (base) => [base, { ...base, id: "middle", dependencies: [base.id] },
    { ...base, id: "leaf", dependencies: ["middle"] }, { ...base, id: "independent" }]);
  try {
    const backend = (first: boolean) => mockFeedbackEngine((prompt) => prompt.context.responsibilities === "VERIFY"
      ? fixtureReview(prompt, first ? "CHANGES_REQUESTED" : "APPROVED") : finding(prompt)).engine;
    const first = await work.claim();
    const second = await work.claim();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(await work.claim()).toBeNull();
    const jobs = await db.collaborationExecution.findMany({ where: { orchestrationPlanId: work.plan.id } });
    const root = jobs.find(({ orchestrationUnitId }) => orchestrationUnitId === "unit-1")!;
    const rootClaim = first!.id === root.id ? first! : second!;
    await work.run(backend(true), rootClaim);
    await work.run(backend(false), first!.id === root.id ? second! : first!);
    expect(await work.claim()).toBeNull();
    const result = await work.read();
    expect(result).toMatchObject({ executionState: "PARTIAL", reserved: 4 });
    expect(result.synthesis).toMatchObject({ provisional: true, units: expect.arrayContaining([
      expect.objectContaining({ unitId: "middle", reason: "DEPENDENCY_BLOCKED", causes: [{ unitId: "unit-1", reason: "MODEL_REQUEST_LIMIT" }] }),
      expect.objectContaining({ unitId: "leaf", reason: "DEPENDENCY_BLOCKED", causes: [{ unitId: "unit-1", reason: "MODEL_REQUEST_LIMIT" }] }),
      expect.objectContaining({ unitId: "independent", verification: "SATISFIED" }),
    ]) });
    const turns = await db.collaborationTurn.findMany({ where: { executionId: root.id }, orderBy: { position: "asc" },
      select: { kind: true, errorCode: true, status: true, attempt: true } });
    expect(turns.map(({ kind }) => kind)).toEqual(["WORK", "VERIFY", "CORRECT"]);
    expect(turns.at(-1)).toMatchObject({ status: "BLOCKED", attempt: 0, errorCode: "MODEL_REQUEST_LIMIT" });
    expect((await db.collaborationExecution.findUniqueOrThrow({ where: { id: root.id } })).modelRequestCount).toBe(limit);
    await artifact("blocked-dependencies", { planId: result.id, version: result.version, units: result.units, synthesis: result.synthesis });
    await artifact("feedback-regression", { historical: { source: "PRIOR_OPENCODE_EVIDENCE", planId: history.plan.id, limit },
      simulation: { planId: result.id, version: result.version, turns, root: root.id } });
  } finally { await work.fixture.cleanup(); }
}, 22000);

it("persiste síntesis provisional, reanuda sin repetir y conserva evaluaciones previas a una corrección", async () => {
  const optional = "Incluir una propuesta adicional.";
  const work = await setup(6, (base) => [{ ...base, promptLimit: 4 }, { ...base, id: "second", dependencies: [base.id] }],
    [{ description: optional, required: false, evidenceType: "STATIC" }]);
  try {
    const previous = Promise.withResolvers<string>();
    const { engine } = mockFeedbackEngine(async (prompt) => {
      if (prompt.context.responsibilities === "WORK") return finding(prompt);
      if (prompt.context.responsibilities === "VERIFY") {
        if (prompt.round === 0) previous.resolve(prompt.inputId);
        return fixtureReview(prompt, prompt.round === 0 ? "CHANGES_REQUESTED" : "APPROVED");
      }
      return { originalId: await previous.promise, feedbackId: prompt.inputId, evidenceId: prompt.evidence.id,
        content: "Se distingue explícitamente el contrato estático del comportamiento en ejecución.", changes: "Se limitó la afirmación al contrato estático." };
    });
    const first = await work.claim();
    expect(first).not.toBeNull();
    await work.command("pause", work.identity);
    await work.run(engine, first);
    const paused = await work.read();
    expect(paused).toMatchObject({ executionState: "PAUSED", reserved: 4,
      synthesis: { outcome: "PAUSED", provisional: true, budget: { limit: 6, used: 4 } } });
    expect(await work.claim()).toBeNull();
    await expect(work.command("resume", work.identity, work.fixture.memberId)).rejects.toMatchObject({ status: 403 });
    await work.command("resume", work.identity);
    expect((await work.read()).reserved).toBe(4);
    await work.run(mockFeedbackEngine((prompt) => {
      if (prompt.context.responsibilities !== "VERIFY") return finding(prompt);
      const review = fixtureReview(prompt, "APPROVED");
      const id = prompt.acceptanceCriteria?.find(({ description }) => description === optional)?.id;
      return { ...review, evaluations: review.evaluations?.map((item) => item.criterionId === id ? {
        ...item, status: "NOT_SATISFIED", reason: "La propuesta adicional no forma parte del resultado.",
      } : item) };
    }).engine);
    const completed = await work.read();
    expect(completed).toMatchObject({ executionState: "COMPLETED", reserved: 6,
      synthesis: { provisional: false, outcome: "COMPLETED", criteria:
        expect.arrayContaining([expect.objectContaining({ required: false, status: "NOT_SATISFIED" })]) } });
    const reviews = await db.collaborationTurn.findMany({ where: { executionId: first!.id, kind: "VERIFY" },
      orderBy: { position: "asc" }, select: { resultId: true, inputId: true, criterionAssessment: true } });
    expect(reviews).toHaveLength(2);
    expect(reviews[0]?.inputId).not.toBe(reviews[1]?.inputId);
    expect(reviews[0]?.criterionAssessment).toMatchObject({ evaluations: expect.arrayContaining([expect.objectContaining({ status: "NOT_SATISFIED" })]) });
    expect(reviews[1]?.criterionAssessment).toMatchObject({ evaluations: expect.arrayContaining([expect.objectContaining({ status: "SATISFIED" })]) });
    expect(completed.synthesisHistory).toMatchObject([{ value: { outcome: "PAUSED" } }]);
    await artifact("partial-synthesis", { planId: completed.id, version: completed.version, paused: paused.synthesis, history: completed.synthesisHistory,
      completed: completed.synthesis, reviews });
  } finally { await work.fixture.cleanup(); }
}, 24000);

it("ordena revocación concurrente con publicación PostgreSQL y registra el bloqueo real", async () => {
  const work = await setup(2);
  const entered = Promise.withResolvers<void>();
  const response = Promise.withResolvers<void>();
  const held = Promise.withResolvers<number>();
  const commit = Promise.withResolvers<void>();
  let worker: Promise<string> | undefined;
  let revoke: Promise<void> | undefined;
  try {
    const claim = await work.claim();
    expect(claim).not.toBeNull();
    const { engine, active } = mockFeedbackEngine(async (prompt) => { entered.resolve(); await response.promise; return finding(prompt); });
    worker = work.run(engine, claim);
    await Promise.race([entered.promise, worker.then(() => { throw new Error("No se inició el prompt"); })]);
    revoke = revoker.$transaction(async (tx) => {
      await tx.workspace.update({ where: { id: work.fixture.workspaceId }, data: { status: "ARCHIVED", archivedAt: new Date() } });
      held.resolve((await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid);
      await commit.promise;
    }, { timeout: 8000 });
    const blocker = await Promise.race([held.promise, revoke.then(() => { throw new Error("No se adquirió el bloqueo"); })]);
    response.resolve();
    let waiting: number | undefined;
    await expect.poll(async () => {
      const rows = await db.$queryRaw<{ pid: number }[]>`SELECT pid FROM pg_stat_activity WHERE ${blocker} = ANY(pg_blocking_pids(pid))
        AND query LIKE '%workspace%FOR SHARE%'`;
      waiting = rows[0]?.pid;
      return waiting;
    }, { timeout: 3500 }).toBeTypeOf("number");
    commit.resolve();
    await revoke;
    await worker;
    const execution = await db.collaborationExecution.findUniqueOrThrow({ where: { id: claim!.id } });
    const published = await db.collaborationEntry.count({ where: { executionId: claim!.id } });
    expect(execution).toMatchObject({ status: "BLOCKED", errorCode: "AUTHORIZATION_REVOKED",
      modelRequestCount: 1, activeSessionId: null, leaseToken: null });
    expect(published).toBe(0);
    expect(active.has("unrelated")).toBe(true);
    races.push({ planId: work.plan.id, version: work.plan.version, scenario: "WORKSPACE_ARCHIVED_AT_PUBLICATION",
      executionId: execution.id, database: { blocker, waiting, order: "REVOCATION_FIRST", waitObserved: true },
      status: execution.status, errorCode: execution.errorCode, published, reserved: execution.modelRequestCount, leaseReleased: !execution.leaseToken });
  } finally {
    response.resolve(); commit.resolve();
    await Promise.allSettled([worker, revoke]);
    await work.fixture.cleanup();
  }
}, 20000);

it("no envía ni reserva si el acceso local se revoca al crear la sesión", async () => {
  const work = await setup(2);
  try {
    const claim = await work.claim();
    expect(claim).not.toBeNull();
    const engine = mockFeedbackEngine(() => { throw new Error("PROMPT_INESPERADO"); });
    const create = engine.engine.createSession;
    engine.engine.createSession = async (...args) => {
      const session = await create(...args);
      await revoker.projectAccessGrant.update({ where: { id: work.fixture.grant.id }, data: { allowAiProcessing: false } });
      return session;
    };
    await work.run(engine.engine, claim);
    const recorded = await db.collaborationExecution.findUniqueOrThrow({ where: { id: claim!.id } });
    expect(recorded).toMatchObject({ status: "BLOCKED", errorCode: "ACCESS_REVOKED", modelRequestCount: 0,
      leaseToken: null, activeSessionId: null });
    expect(await db.collaborationEntry.count({ where: { executionId: recorded.id } })).toBe(0);
    races.push({ scenario: "LOCAL_GRANT_BEFORE_SEND", executionId: recorded.id, status: recorded.status,
      errorCode: recorded.errorCode, reserved: recorded.modelRequestCount, leaseReleased: true, published: 0 });
  } finally { await work.fixture.cleanup(); }
}, 15000);

it("rechaza consentimiento revocado tras la respuesta y mantiene la sesión no confirmada", async () => {
  const work = await setup(4, (base) => [base, { ...base, id: "second", dependencies: [base.id] }]);
  try {
    const wire = mockFeedbackEngine(answer, false);
    wire.engine.observedRetries = async () => {
      const job = await db.collaborationExecution.findFirstOrThrow({ where: { orchestrationPlanId: work.plan.id, status: "RUNNING" } });
      await work.fixture.command({ action: "revokeConsent", taskId: work.task.id, executionId: job.id });
      return 0;
    };
    const id = await work.run(wire.engine);
    const uncertain = await work.read();
    expect(uncertain).toMatchObject({ executionState: "BLOCKED", reserved: 1, synthesis: { provisional: true,
      reconciliation: [{ executionId: id, reason: "INTERRUPTION_UNCONFIRMED" }] } });
    expect(await db.collaborationEntry.count({ where: { executionId: id } })).toBe(0);
    const restore = await work.claim();
    expect(restore?.id).toBe(id);
    const confirmation = mockFeedbackEngine(() => { throw new Error("PROMPT_DUPLICADO"); });
    await work.run(confirmation.engine, restore);
    const reconciled = await work.read();
    expect(reconciled).toMatchObject({ executionState: "BLOCKED", reserved: 1, synthesis: { reconciliation: [] } });
    expect(reconciled.synthesisHistory).toMatchObject([{ value: { reconciliation: [{ executionId: id }] } }]);
    expect(wire.active.has("unrelated")).toBe(true);
    expect(await work.claim()).toBeNull();
    races.push({ scenario: "CONSENT_AFTER_RESPONSE", executionId: id, reserved: reconciled.reserved, published: 0,
      uncertain: uncertain.synthesis, reconciled: reconciled.synthesis });
  } finally { await work.fixture.cleanup(); }
}, 18000);

it("sintetiza una unidad fallida por límite de recuperación sin otro trabajo pendiente", async () => {
  const work = await setup(2);
  try {
    const claim = await work.claim();
    expect(claim).not.toBeNull();
    await db.collaborationExecution.update({ where: { id: claim!.id }, data: { leaseExpiresAt: new Date(0), attempt: 3 } });
    expect(await work.claim()).toBeNull();
    expect(await work.read()).toMatchObject({ executionState: "FAILED", reserved: 0,
      synthesis: { outcome: "FAILED", provisional: false, units: [{ reason: "RECOVERY_LIMIT" }] } });
  } finally { await work.fixture.cleanup(); }
}, 12000);

it("mantiene resultados aceptados y rechaza reanudación con consentimiento retirado", async () => {
  const work = await setup(4, (base) => [base, { ...base, id: "second", dependencies: [base.id] }]);
  try {
    await work.run(mockFeedbackEngine(answer).engine);
    await work.command("pause", work.identity);
    const paused = await work.read();
    const child = paused.executions.find(({ orchestrationUnitId }) => orchestrationUnitId === "second")!;
    await work.fixture.command({ action: "revokeConsent", taskId: work.task.id, executionId: child.id });
    await expect(work.command("resume", work.identity)).rejects.toThrow("autorización revocada");
    const state = await work.read();
    expect(state).toMatchObject({ executionState: "PAUSED", reserved: 2, accepted: paused.accepted });
    expect(await work.claim()).toBeNull();
    races.push({ scenario: "CONSENT_WHILE_PAUSED", executionId: child.id, reserved: state.reserved, accepted: state.accepted,
      status: state.executionState, resumeRejected: true });
  } finally { await work.fixture.cleanup(); }
}, 14000);

it("un conflicto efectivo impide reclamar y el OWNER habilita la reevaluación", async () => {
  const key = "catalog-code.wire-type";
  let conflictId = "";
  let proposalId = "";
  const work = await setup(2, (base) => [{ ...base, decisionKeys: [key] }], [], async (fixture, task) => {
    const left = await task.publish("text", "Conservar el tipo cadena.", "PROPOSAL", "string");
    const right = await task.publish("number", "Reemplazar por el tipo entero.", "PROPOSAL", "integer");
    await fixture.command({ action: "registerConflict", taskId: task.id, scopeKey: key, leftId: left.id, rightId: right.id,
      description: "Opciones incompatibles para un mismo campo." });
    const conflict = await db.collaborationConflict.findFirstOrThrow({ where: { taskId: task.id } });
    conflictId = conflict.id;
    const job = await task.start("CONFLICT_REVIEW", conflict.id, 1);
    const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    expect(claim?.id).toBe(job.id);
    const { engine } = mockFeedbackEngine((prompt) => ({ publicationIds: prompt.publications, evidenceId: prompt.evidence.id,
      candidateId: left.id, reason: "El contrato declarativo exige conservar texto.", alternatives: ["Texto conserva.", "Entero destruye."],
      constraintsSatisfied: true }));
    await runCollaboration({ claim: claim!, machineId: fixture.machineId, database: db, engine });
    proposalId = (await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } })).proposalId!;
  });
  try {
    expect(await work.claim()).toBeNull();
    const blocked = await work.read();
    expect(blocked).toMatchObject({ executionState: "BLOCKED", synthesis: { outcome: "BLOCKED",
      criteria: [{ status: "BLOCKED" }], units: [{ reason: "UNRESOLVED_DECISION" }] } });
    await work.fixture.command({ action: "resolveConflict", taskId: work.task.id, conflictId, proposalId, approve: true });
    expect(await work.read()).toMatchObject({ executionState: "PENDING", synthesis: null, reserved: 0 });
    await work.run(mockFeedbackEngine(answer).engine);
    expect(await work.read()).toMatchObject({ executionState: "COMPLETED", synthesis: { criteria: [{ status: "SATISFIED",
      evaluations: [{ decisions: [{ scopeKey: key }] }] }] } });
  } finally { await work.fixture.cleanup(); }
}, 22000);

it("rechaza el criterio de otro Workspace y conserva el hallazgo sin veredicto falso", async () => {
  const work = await setup(2);
  const foreign = await setup(2);
  try {
    const criterion = planDocument.parse(foreign.plan.document).acceptance![0]!;
    await expect(listOrchestration(work.fixture.ownerId, foreign.fixture.workspaceId, foreign.task.id, db)).rejects.toMatchObject({ status: 404 });
    const { engine } = mockFeedbackEngine((prompt) => {
      if (prompt.context.responsibilities !== "VERIFY") return finding(prompt);
      const review = fixtureReview(prompt, "APPROVED");
      return { ...review, evaluations: review.evaluations?.map((item) => ({ ...item, criterionId: criterion.id })) };
    });
    const id = await work.run(engine);
    expect(await db.collaborationExecution.findUniqueOrThrow({ where: { id } }))
      .toMatchObject({ status: "BLOCKED", errorCode: "CRITERION_REFERENCE_INVALID" });
    expect(await db.collaborationEntry.count({ where: { executionId: id, kind: "REVIEW_RESULT" } })).toBe(0);
    expect((await work.read()).accepted).toHaveLength(0);
  } finally { await foreign.fixture.cleanup(); await work.fixture.cleanup(); }
}, 17000);

it("preserva una revisión consolidada cuando el Worker se ordena antes que la revocación", async () => {
  const work = await setup(2);
  const reviewReady = Promise.withResolvers<void>();
  const deliver = Promise.withResolvers<void>();
  const boardHeld = Promise.withResolvers<number>();
  const releaseBoard = Promise.withResolvers<void>();
  const revokerReady = Promise.withResolvers<number>();
  let worker: Promise<string> | undefined;
  let gate: Promise<void> | undefined;
  let revoke: Promise<unknown> | undefined;
  try {
    const { engine } = mockFeedbackEngine(async (prompt) => {
      if (prompt.context.responsibilities === "VERIFY") { reviewReady.resolve(); await deliver.promise; }
      return answer(prompt);
    });
    worker = work.run(engine);
    await Promise.race([reviewReady.promise, worker.then(() => { throw new Error("No se inició la revisión"); })]);
    gate = revoker.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "collaborationBoard" WHERE id = ${work.plan.boardId} FOR UPDATE`;
      boardHeld.resolve((await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid);
      await releaseBoard.promise;
    }, { timeout: 9500 });
    const gatePid = await boardHeld.promise;
    deliver.resolve();
    let workerPid = 0;
    await expect.poll(async () => {
      const rows = await db.$queryRaw<{ pid: number }[]>`SELECT pid FROM pg_stat_activity
        WHERE ${gatePid} = ANY(pg_blocking_pids(pid)) AND query LIKE '%UPDATE%collaborationBoard%'`;
      workerPid = rows[0]?.pid ?? 0;
      return workerPid;
    }, { timeout: 3500 }).toBeGreaterThan(0);
    revoke = revoker.$transaction(async (tx) => {
      revokerReady.resolve((await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid);
      await tx.workspace.update({ where: { id: work.fixture.workspaceId }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    }, { timeout: 9500 });
    const revokerPid = await revokerReady.promise;
    await expect.poll(async () => {
      return (await db.$queryRaw<{ waits: boolean }[]>`SELECT ${workerPid} = ANY(pg_blocking_pids(${revokerPid})) AS waits`)[0]?.waits;
    }, { timeout: 3500 }).toBe(true);
    releaseBoard.resolve();
    await Promise.all([gate, revoke, worker]);
    const review = await db.collaborationEntry.findFirstOrThrow({ where: { taskId: work.task.id, kind: "REVIEW_RESULT" } });
    expect(review.payload).toMatchObject({ verdict: "APPROVED" });
    expect(await db.collaborationEntry.count({ where: { taskId: work.task.id, kind: "REVIEW_RESULT" } })).toBe(1);
    races.push({ scenario: "PUBLICATION_ORDERED_FIRST", planId: work.plan.id, reviewId: review.id,
      database: { gatePid, workerPid, revokerPid, waitObserved: true, order: "PUBLICATION_FIRST" }, published: 1 });
  } finally {
    deliver.resolve(); releaseBoard.resolve();
    await Promise.allSettled([worker, gate, revoke]);
    await work.fixture.cleanup();
  }
}, 22000);

it("una respuesta tardía de un lease vencido no altera la reconciliación del reemplazo", async () => {
  const work = await setup(2);
  const entered = Promise.withResolvers<void>();
  const deliver = Promise.withResolvers<void>();
  let old: Promise<string> | undefined;
  try {
    const first = await work.claim();
    expect(first).not.toBeNull();
    const simulation = mockFeedbackEngine(answer);
    simulation.engine.observedRetries = async () => { entered.resolve(); await deliver.promise; return 0; };
    old = work.run(simulation.engine, first);
    await Promise.race([entered.promise, old.then(() => { throw new Error("No se recibió la respuesta anterior"); })]);
    await db.collaborationExecution.update({ where: { id: first!.id }, data: { leaseExpiresAt: new Date(0) } });
    const replacement = await claimNextWorkerAnalysis("replacement-07-2", db, work.fixture.machineId);
    expect(replacement?.id).toBe(first!.id);
    expect(replacement?.leaseToken).not.toBe(first!.leaseToken);
    await revoker.specialistAssignment.updateMany({ where: { workspaceId: work.fixture.workspaceId }, data: { enabled: false } });
    await work.run(simulation.engine, replacement);
    const snapshot = await db.collaborationExecution.findUniqueOrThrow({ where: { id: first!.id } });
    deliver.resolve();
    await old;
    expect(await db.collaborationExecution.findUniqueOrThrow({ where: { id: first!.id } })).toEqual(snapshot);
    expect(snapshot).toMatchObject({ status: "BLOCKED", errorCode: "MODEL_OUTCOME_UNCERTAIN", modelRequestCount: 1 });
    expect(simulation.stopped).toHaveLength(0); // La respuesta ya llegó: el motor confirma que terminó.
    expect(simulation.active.has("unrelated")).toBe(true);
    expect(await db.collaborationEntry.count({ where: { executionId: snapshot.id } })).toBe(0);
    races.push({ scenario: "EXPIRED_LEASE", executionId: snapshot.id, reserved: snapshot.modelRequestCount, published: 0,
      replacementPreserved: true, leaseReplaced: true, responseReceivedBeforeReplacement: true });
  } finally {
    deliver.resolve();
    await old;
    await work.fixture.cleanup();
  }
}, 18000);

it("rechaza autoevaluación y veredicto anterior aunque el criterio mantenga su ID", async () => {
  const work = await setup(2);
  try {
    const definition = planDocument.parse(work.plan.document);
    const unit = definition.units[0]!;
    const self = await work.command("revise", { ...work.identity, units: [{ ...unit, reviewerId: unit.participantId }] });
    expect(self).toMatchObject({ status: "INVALID", errors: expect.arrayContaining(["INDEPENDENT_REVIEW_REQUIRED"]) });
    await expect(work.command("approve", { planId: self.id, digest: self.digest })).rejects.toMatchObject({ status: 409 });
    const originalId = await work.run(mockFeedbackEngine((prompt) => {
      if (prompt.context.responsibilities !== "VERIFY") return finding(prompt);
      const review = fixtureReview(prompt, "APPROVED");
      return { ...review, evaluations: review.evaluations?.map((item) => ({ ...item,
        status: "NOT_SATISFIED", reason: "La conclusión no cubre la totalidad del criterio obligatorio." })) };
    }).engine);
    const previous = await db.orchestrationPlan.findUniqueOrThrow({ where: { id: work.plan.id }, select: { synthesis: true } });
    expect(previous.synthesis).toMatchObject({ outcome: "PARTIAL", criteria: [{ required: true, status: "NOT_SATISFIED" }] });
    const publication = await db.collaborationEntry.findFirstOrThrow({ where: { executionId: originalId, kind: "FINDING" } });
    const next = await work.command("propose", { request: { strategy: "HYBRID", budget: 2, description: "Revisar de nuevo la evidencia." } });
    expect(planDocument.parse(next.document).acceptance).toEqual(definition.acceptance);
    expect(next.digest).not.toBe(work.plan.digest);
    const identity = { planId: next.id, digest: next.digest };
    const approver = { workspaceId: work.fixture.workspaceId, userId: work.fixture.memberId };
    await db.workspaceMembership.updateMany({ where: approver, data: { role: "OWNER" } });
    await work.command("approve", identity, work.fixture.memberId);
    await work.command("start", { ...identity, machineId: work.fixture.machineId, consent: true });
    await revoker.workspaceMembership.updateMany({ where: approver, data: { status: "INACTIVE" } });
    expect(await work.claim()).toBeNull();
    expect(await work.read().catch(() => null)).toBeNull(); // El aprobador inactivo tampoco puede consultar.
    const blockedBeforeClaim = await db.collaborationExecution.findFirstOrThrow({ where: { orchestrationPlanId: next.id } });
    expect(blockedBeforeClaim).toMatchObject({ status: "PENDING", modelRequestCount: 0, leaseToken: null });
    await revoker.workspaceMembership.updateMany({ where: approver, data: { status: "ACTIVE" } });
    const id = await work.run(mockFeedbackEngine((prompt) => prompt.context.responsibilities === "VERIFY"
      ? { ...fixtureReview(prompt, "APPROVED"), reviewedId: publication.id } : finding(prompt)).engine);
    expect(await db.collaborationExecution.findUniqueOrThrow({ where: { id } }))
      .toMatchObject({ status: "BLOCKED", errorCode: "MODEL_REFERENCE_MISMATCH" });
    expect(await db.collaborationEntry.count({ where: { executionId: id, kind: "REVIEW_RESULT" } })).toBe(0);
  } finally { await work.fixture.cleanup(); }
}, 20000);
