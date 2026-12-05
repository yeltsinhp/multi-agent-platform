import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "dotenv";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { OpenCodeAdapter, type ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { setupInferredPlan } from "../../tests/fixtures/orchestration-scope.ts";
import { listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";

config({ quiet: true });
if (process.env.MAP_REAL_DYNAMIC_PROBE !== "1" || !process.argv.includes("--confirm")) throw new Error("CONSENT_REQUIRED");
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
await mkdir("artifacts", { recursive: true });
const path = (name: string) => resolve("artifacts", `phase-07-1-${name}.json`);
const retry = process.argv.includes("--retry-budget");
const previousBudget = retry ? JSON.parse(await readFile(path("prompt-budget"), "utf8")) : null;
const previousTransfer = retry ? JSON.parse(await readFile(path("dependent-unit-transfer"), "utf8")) : null;
if (retry) {
  if (previousBudget?.ownPrompts !== 2 || previousBudget.blocker !== null || previousBudget.status !== "BLOCKED"
    || !previousTransfer?.result?.executions.some((job: { errorCode: string }) => job.errorCode === "MODEL_REQUEST_LIMIT"))
    throw new Error("RETRY_NOT_AUTHORIZED");
  await writeFile(resolve("artifacts/.phase-07-1-retry.lock"), "", { flag: "wx" });
} else await writeFile(path("prompt-budget"), '{"status":"RESERVED","maximum":8}\n', { flag: "wx" });
const save = (name: string, value: unknown) => writeFile(path(name), `${JSON.stringify(value, null, 2)}\n`);
const started = Date.now();
const prompts: { sessionId: string; startedAt: number; completedAt?: number; model?: unknown; retries?: number | null }[] =
  previousBudget?.prompts ?? [];
let engine: OpenCodeAdapter | undefined;
let blocker: string | null = null;
let exported = false;
let status: string | null = null;
try {
  if (await db.localMachine.count({ where: { providerPauseCode: { not: null } } })) throw new Error("PROVIDER_PAUSED");
  process.env.MAP_ORCHESTRATION_FIXTURES = "1";
  const task = await setupInferredPlan(db, retry ? 2 : 0);
  engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve("sandbox")] });
  const adapter = engine;
  const measured: ExecutionEngine = {
    health: adapter.health.bind(adapter), resolveModel: adapter.resolveModel.bind(adapter),
    createSession: adapter.createSession.bind(adapter), isActive: adapter.isActive.bind(adapter),
    interrupt: adapter.interrupt.bind(adapter), close: async () => {},
    async observedRetries(id) {
      const value = await adapter.observedRetries(id);
      const prompt = prompts.find(({ sessionId }) => sessionId === id);
      if (prompt) prompt.retries = value;
      return value;
    },
    async prompt(sessionId, text, signal) {
      if (prompts.length >= 8 || blocker) throw new Error("PROBE_LIMIT");
      const record: (typeof prompts)[number] = { sessionId, startedAt: Date.now() };
      prompts.push(record);
      try {
        const response = await adapter.prompt(sessionId, text, signal);
        record.model = response.model ?? null;
        return response;
      } catch (error) {
        const code = (error as { status?: number }).status;
        if (code === 401 || code === 429) blocker = `PROVIDER_${code}`;
        throw error;
      } finally { record.completedAt = Date.now(); }
    },
  };
  await task.command("start", { ...task.identity, machineId: task.fixture.machineId, consent: true });
  for (let index = 0; index < 4 && !blocker; index++) {
    const claim = await claimNextWorkerAnalysis(task.fixture.workerId, db, task.fixture.machineId);
    if (!claim) break;
    const timer = setInterval(() => { void renewLease(claim, task.fixture.workerId, db).catch(() => undefined); }, 8000);
    try { await runCollaboration({ claim, machineId: task.fixture.machineId, database: db, engine: measured }); }
    finally { clearInterval(timer); }
  }
  const [result] = await listOrchestration(task.fixture.ownerId, task.fixture.workspaceId, task.taskId, db);
  const entries = await db.collaborationEntry.findMany({ where: { taskId: task.taskId }, orderBy: { sequence: "asc" } });
  const turns = await db.collaborationTurn.findMany({ where: { taskId: task.taskId },
    orderBy: [{ executionId: "asc" }, { position: "asc" }], select: { id: true, context: true, contextDigest: true, kind: true,
      executionId: true, status: true, sessionId: true, model: true, participantId: true, resultId: true, errorCode: true } });
  status = result?.executionState ?? null;
  await save("dependent-unit-transfer", { source: "OPENCODE_ADAPTER_AND_POSTGRES", plan: task.plan, initial: task.initial,
    approval: { id: task.approval.id, digest: task.approval.digest, approvedAt: task.approval.approvedAt, actor: "TEST_OWNER" },
    participantsBeforeApproval: task.beforeApproval, result, entries, turns, ...(previousTransfer ? { previousAttempt: previousTransfer } : {}) });
  exported = true;
} catch (error) {
  const message = error instanceof Error ? error.message : "";
  blocker ??= /^[A-Z_]+$/u.test(message) ? message : "PROBE_FAILED";
  process.exitCode = 1;
} finally {
  if (!exported) await save("dependent-unit-transfer", { status: "NOT_EXECUTED_OR_INCOMPLETE", blocker });
  await save("prompt-budget", { source: "ADAPTER_INVOCATIONS", maximum: 8, prompts, ownPrompts: prompts.length,
    plannerPrompts: 0, peakOwnPrompts: prompts.length ? 1 : 0, blocker, status, elapsedMs: Date.now() - started + (previousBudget?.elapsedMs ?? 0) });
  await engine?.close();
  await db.$disconnect();
  console.log(JSON.stringify({ status, blocker, ownPrompts: prompts.length }));
}
