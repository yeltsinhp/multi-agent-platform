import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "dotenv";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { OpenCodeAdapter } from "@multi-agent-platform/opencode-adapter";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";

const root = resolve(import.meta.dirname, "../..");
config({ path: resolve(root, ".env"), quiet: true });
assert(process.argv.includes("--confirm") && process.env.MAP_REAL_FEEDBACK_PROBE === "1");
const file = (name: string) => resolve(root, "artifacts", `phase-06-1-${name}.json`);
const load = async (name: string) => JSON.parse(await readFile(file(name), "utf8"));
const save = (name: string, value: unknown) => writeFile(file(name), `${JSON.stringify(value, null, 2)}\n`);
const previous = await load("prompt-budget");
const old = await load("correction-cycle");
assert.equal(previous.reserved, 3);
assert.equal(old.errorCode, "MODEL_STRUCTURE_INVALID");
assert.equal((await load("conflict-resolution")).final.status, "RESOLVED");
await writeFile(resolve(root, "artifacts/.phase-06-1-resume.lock"), "", { flag: "wx" });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
const started = Date.now();
let engine: OpenCodeAdapter | undefined;
const job = await db.collaborationExecution.findUniqueOrThrow({ where: { id: old.executionId } });
try {
  assert.equal(job.modelRequestCount, 2);
  assert.equal(job.activeSessionId, null);
  assert.equal(job.status, "BLOCKED");
  assert.equal(job.errorCode, "MODEL_STRUCTURE_INVALID");
  assert.equal(await db.localMachine.count({ where: { providerPauseCode: { not: null } } }), 0);
  engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
  await db.$transaction(async (tx) => {
    const turn = await tx.collaborationTurn.findFirstOrThrow({ where: { executionId: job.id, kind: "CORRECT",
      status: "BLOCKED", errorCode: "MODEL_STRUCTURE_INVALID" } });
    await tx.collaborationTurn.update({ where: { id: turn.id }, data: { status: "PENDING" } });
    await tx.collaborationExecution.update({ where: { id: job.id }, data: { status: "PENDING" } });
    await tx.collaborationReview.update({ where: { id: turn.reviewId! }, data: { status: "CHANGES_REQUESTED" } });
  });
  const workerId = "feedback-recovery";
  const claim = await claimNextWorkerAnalysis(workerId, db, job.machineId);
  assert(claim?.id === job.id && "kind" in claim && claim.kind === "COLLABORATION");
  const heartbeat = setInterval(() => { void renewLease(claim, workerId, db).catch(() => undefined); }, 8000);
  try { await runCollaboration({ claim, machineId: job.machineId, engine, database: db }); }
  finally { clearInterval(heartbeat); }
} finally {
  const final = await db.collaborationExecution.findUniqueOrThrow({ where: { id: job.id },
    include: { turns: { orderBy: { position: "asc" }, include: { result: true, participant: { select: { snapshot: true } }, review: true } } } });
  const errorCode = final.errorCode;
  await save("correction-cycle", { ...old, status: final.status, errorCode, cycle: final.turns[0]?.review,
    turns: final.turns, checkpoint: final.checkpoint, previousAttempt: old });
  const semantic = await load("semantic-review");
  await save("semantic-review", { ...semantic, initialExecutionStatus: semantic.executionStatus,
    initialErrorCode: semantic.errorCode, executionStatus: final.status, errorCode });
  const executions = previous.executions.map((entry: { id: string }) => entry.id !== job.id ? entry : {
    id: final.id, modelRequestCount: final.modelRequestCount, status: final.status, errorCode,
  });
  await save("prompt-budget", { ...previous, status: final.status === "COMPLETED" ? "COMPLETED" : "PARTIAL",
    reserved: previous.reserved + final.modelRequestCount - job.modelRequestCount, elapsedMs: previous.elapsedMs + Date.now() - started,
    structuralRetries: final.modelRequestCount - job.modelRequestCount > 0 ? 1 : 0, executions });
  await engine?.close();
  await db.$disconnect();
  console.log(JSON.stringify({ status: final.status, errorCode, reserved: previous.reserved + final.modelRequestCount - job.modelRequestCount,
    review: final.turns[0]?.review?.status }));
}
