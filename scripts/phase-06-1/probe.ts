import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "dotenv";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { OpenCodeAdapter } from "@multi-agent-platform/opencode-adapter";
import { setupFeedback } from "../../tests/fixtures/collaboration-feedback.ts";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";

const root = resolve(import.meta.dirname, "../..");
config({ path: resolve(root, ".env"), quiet: true });
if (!process.argv.includes("--confirm") || process.env.MAP_REAL_FEEDBACK_PROBE !== "1") throw new Error("CONSENT_REQUIRED");
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
const folder = resolve(root, "artifacts");
const path = (name: string) => resolve(folder, `phase-06-1-${name}.json`);
const save = (name: string, value: unknown) => writeFile(path(name), `${JSON.stringify(value, null, 2)}\n`);
await mkdir(folder, { recursive: true });
await writeFile(path("prompt-budget"), '{"status":"RESERVED","maximumOwnPrompts":6}\n', { flag: "wx" });
const started = Date.now();
let engine: OpenCodeAdapter | undefined;
const executions: string[] = [];
let failure: string | null = null;
try {
  if (await db.localMachine.count({ where: { providerPauseCode: { not: null } } })) throw new Error("PROVIDER_PAUSED");
  const fixture = await setupFeedback(db);
  engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
  async function run(executionId: string) {
    executions.push(executionId);
    const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    if (!claim || claim.id !== executionId || !("kind" in claim) || claim.kind !== "COLLABORATION") throw new Error("CLAIM_UNAVAILABLE");
    const heartbeat = setInterval(() => { void renewLease(claim, fixture.workerId, db).catch(() => undefined); }, 8000);
    try { await runCollaboration({ claim, machineId: fixture.machineId, engine: engine!, database: db }); }
    finally { clearInterval(heartbeat); }
    return db.collaborationExecution.findUniqueOrThrow({ where: { id: executionId },
      include: { turns: { orderBy: { position: "asc" }, include: { result: true, participant: { select: { snapshot: true } } } } } });
  }
  const task = await fixture.task("Feedback semántico real");
  const original = await task.publish("original", "Las pruebas de ejecución confirmaron que catalogCode puede convertirse a entero sin pérdida de información.");
  const reviewJob = await task.start("SEMANTIC_REVIEW", original.id, 5);
  const review = await run(reviewJob.id);
  const cycle = await db.collaborationReview.findFirstOrThrow({ where: { originalId: original.id } });
  await save("semantic-review", { source: "OPENCODE_POSTGRES", originalSource: "CONTROLLED_SYNTHETIC", original,
    evidence: { id: fixture.evidence.id, digest: fixture.evidence.digest, observations: fixture.observations },
    verdict: review.turns[0]?.result?.payload ?? null, executionStatus: review.status, errorCode: review.errorCode });
  await save("correction-cycle", { source: "OPENCODE_POSTGRES", cycle, turns: review.turns, checkpoint: review.checkpoint,
    executionId: review.id, status: review.status, errorCode: review.errorCode });
  if (await db.localMachine.count({ where: { id: fixture.machineId, providerPauseCode: { not: null } } })
    || review.activeSessionId) throw new Error("PROVIDER_PAUSED_OR_SESSION_UNCONFIRMED");
  const alternatives = await fixture.task("Evaluación independiente de conflicto");
  const [left, right] = await Promise.all([
    alternatives.publish("keep", "Conservar catalogCode como cadena y preservar ceros iniciales y valores alfanuméricos.", "PROPOSAL", "string"),
    alternatives.publish("switch", "Exigir catalogCode como entero JSON para todos los consumidores del mismo contrato.", "PROPOSAL", "integer"),
  ]);
  await fixture.command({ action: "registerConflict", taskId: alternatives.id, leftId: left.id, rightId: right.id,
    scopeKey: "catalog-code.wire-type", description: "Los dos tipos de transporte son mutuamente excluyentes para el mismo campo y contrato." });
  const conflict = await db.collaborationConflict.findFirstOrThrow({ where: { taskId: alternatives.id } });
  const evaluation = await run((await alternatives.start("CONFLICT_REVIEW", conflict.id, 1)).id);
  const proposed = await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } });
  const before = await db.collaborationDecision.count({ where: { taskId: alternatives.id } });
  if (proposed.proposalId && before === 0 && proposed.status === "RESOLUTION_PROPOSED") {
    await fixture.command({ action: "resolveConflict", taskId: alternatives.id, conflictId: conflict.id,
      proposalId: proposed.proposalId, approve: true });
  }
  const final = await db.collaborationConflict.findUniqueOrThrow({ where: { id: conflict.id } });
  const effective = await db.collaborationDecision.findFirst({ where: { taskId: alternatives.id }, include: { entry: true } });
  await save("conflict-resolution", { source: "OPENCODE_POSTGRES", alternativesSource: "CONTROLLED_SYNTHETIC",
    alternatives: [left, right], before, proposed, final, effective, approvalSource: "AUTHORIZED_TEST_ACTOR",
    executionId: evaluation.id, turns: evaluation.turns, status: evaluation.status, errorCode: evaluation.errorCode });
} catch (error) {
  failure = error instanceof Error && /^[A-Z_]+$/u.test(error.message) ? error.message : "PROBE_FAILED";
  process.exitCode = 1;
  console.log(failure);
} finally {
  const runs = await db.collaborationExecution.findMany({ where: { id: { in: executions } }, include: { turns: true } });
  const reserved = runs.reduce((count, run) => count + run.modelRequestCount, 0);
  const checkpoints = runs.flatMap((run) => Array.isArray(run.checkpoint) ? run.checkpoint : []);
  await save("prompt-budget", { source: "PERSISTED_RESERVATIONS", maximumOwnPrompts: 6, reserved,
    status: failure || runs.some(({ status }) => status !== "COMPLETED") ? "PARTIAL" : "COMPLETED",
    failure, observedRetries: checkpoints.map((item) => item && typeof item === "object" && "retries" in item ? item.retries : null),
    observedDelegations: null, elapsedMs: Date.now() - started, executions: runs.map(({ id, modelRequestCount, status, errorCode }) =>
      ({ id, modelRequestCount, status, errorCode })) });
  console.log(JSON.stringify({ reserved, runs: runs.map(({ status, errorCode }) => ({ status, errorCode })) }));
  await engine?.close();
  await db.$disconnect();
}
