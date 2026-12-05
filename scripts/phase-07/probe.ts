import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "dotenv";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { OpenCodeAdapter, type ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { setupFeedback } from "../../tests/fixtures/collaboration-feedback.ts";
import { changeOrchestration, listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";

config({ quiet: true });
if (process.env.MAP_REAL_ORCHESTRATION_PROBE !== "1" || !process.argv.includes("--confirm")) throw new Error("CONSENT_REQUIRED");
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
const folder = resolve("artifacts");
await mkdir(folder, { recursive: true });
const path = (suffix: string) => resolve(folder, `phase-07-${suffix}.json`);
await writeFile(path("prompt-budget"), '{"status":"RESERVED","maximum":12}\n', { flag: "wx" });
const save = (suffix: string, data: unknown) => writeFile(path(suffix), `${JSON.stringify(data, null, 2)}\n`);
const started = Date.now();
const prompts: { sessionId: string; startedAt: number; endedAt: number | null; model?: unknown; retries?: number | null; status?: number }[] = [];
const outcomes: { scenario: string; executionState: string | null | undefined; errorCode?: string }[] = [];
let adapter: OpenCodeAdapter | undefined;
let overlap: { start: number; end: number; sessions: string[] } | null = null;
let blocker: string | null = null;
let peak = 0;
let active = 0;
process.env.MAP_ORCHESTRATION_FIXTURES = "1";
try {
  if (await db.localMachine.count({ where: { providerPauseCode: { not: null } } })) throw new Error("PROVIDER_PAUSED");
  adapter = await OpenCodeAdapter.connect({ allowedRoots: [resolve("sandbox")] });
  const engine = adapter;
  const measured: ExecutionEngine = {
    health: engine.health.bind(engine), resolveModel: engine.resolveModel.bind(engine),
    createSession: engine.createSession.bind(engine), isActive: engine.isActive.bind(engine),
    interrupt: engine.interrupt.bind(engine), close: async () => {},
    observedRetries: async (id) => {
      const retries = await engine.observedRetries(id);
      const prompt = prompts.find(({ sessionId }) => sessionId === id);
      if (prompt) prompt.retries = retries;
      return retries;
    },
    async prompt(sessionId, text, signal) {
      if (prompts.length >= 12 || active >= 2 || blocker) throw new Error("PROBE_LIMIT");
      const info = { sessionId, startedAt: Date.now(), endedAt: null as number | null,
        model: null as unknown, status: 0 };
      prompts.push(info);
      peak = Math.max(peak, ++active);
      try {
        const result = await engine.prompt(sessionId, text, signal);
        info.model = result.model ?? null;
        return result;
      } catch (error) {
        info.status = (error as { status?: number }).status ?? 0;
        if (info.status === 401 || info.status === 429) blocker = `PROVIDER_${info.status}`;
        throw error;
      } finally { info.endedAt = Date.now(); active--; }
    },
  };
  for (const scenario of ["multiproject-orchestration", "single-project-orchestration"]) {
    if (blocker) break;
    const multi = scenario === "multiproject-orchestration";
    const constructor = await setupFeedback(db, multi ? 2 : 1, 0, { teamPerProject: true, independent: !multi });
    const objective = multi
      ? "Identificar el impacto del cambio de representación y contrastar las restricciones del productor y del consumidor."
      : "Identificar qué garantiza el formato de la biblioteca sobre el orden y qué evidencia faltaría para validarlo.";
    const task = await constructor.task(`Probe de orquestación: ${scenario}`, objective);
    const cmd = (body: unknown) => changeOrchestration(constructor.ownerId, constructor.workspaceId, body, db);
    const plan = await cmd({ action: "propose", taskId: task.id, request: {
      description: objective, strategy: multi ? "HYBRID" : "SEQUENTIAL", priority: 0, budget: multi ? 4 : 2,
    } });
    const identity = { taskId: task.id, planId: plan.id, digest: plan.digest };
    const approval = await cmd({ action: "approve", ...identity });
    await cmd({ action: "start", ...identity, machineId: constructor.machineId, consent: true });
    const start = prompts.length;
    for (let iteration = 0; iteration < 6 && !blocker; iteration++) {
      const workers = [`phase07-${scenario}-a`, `phase07-${scenario}-b`];
      const claims = await Promise.all(workers.map((id) => claimNextWorkerAnalysis(id, db, constructor.machineId)));
      if (claims.every((item) => !item)) break;
      await Promise.all(claims.map(async (claim, index) => {
        if (!claim) return;
        const timer = setInterval(() => { void renewLease(claim, workers[index]!, db).catch(() => undefined); }, 8000);
        try { await runCollaboration({ claim, machineId: constructor.machineId, database: db, engine: measured }); }
        finally { clearInterval(timer); }
      }));
    }
    const [result] = await listOrchestration(constructor.ownerId, constructor.workspaceId, task.id, db);
    const entries = await db.collaborationEntry.findMany({ where: { taskId: task.id }, orderBy: { sequence: "asc" } });
    const turns = await db.collaborationTurn.findMany({ where: { taskId: task.id }, orderBy: [{ executionId: "asc" }, { position: "asc" }],
      select: { id: true, kind: true, executionId: true, participantId: true, model: true, context: true,
        contextDigest: true, sessionId: true, resultId: true, errorCode: true, startedAt: true, completedAt: true } });
    const ownPrompts = prompts.slice(start);
    if (multi) {
      const roots = turns.filter(({ kind }) => kind === "WORK").map((turn) => ownPrompts.find(({ sessionId }) => sessionId === turn.sessionId));
      if (roots.length === 2 && roots.every((item) => item?.endedAt)) {
        const begin = Math.max(...roots.map((item) => item!.startedAt));
        const end = Math.min(...roots.map((item) => item!.endedAt!));
        if (begin < end) overlap = { start: begin, end, sessions: roots.map((item) => item!.sessionId) };
      }
    }
    await save(scenario, { source: ownPrompts.length ? "OPENCODE_ADAPTER_AND_POSTGRES" : "POSTGRES_NO_MODEL_PROMPT",
      planner: "DETERMINISTIC", objective, plan, approval: { id: approval.id, digest: approval.digest, approvedAt: approval.approvedAt,
        actor: "OWNER_TEST_FIXTURE" }, result, entries, turns, prompts: ownPrompts });
    outcomes.push({ scenario, executionState: result?.executionState });
  }
} catch (error) {
  const reason = error instanceof Error ? error.message : "";
  blocker ??= /^[A-Z_]+$/u.test(reason) ? reason : "PROBE_FAILED";
  process.exitCode = 1;
} finally {
  for (const scenario of ["multiproject-orchestration", "single-project-orchestration"]) {
    if (!outcomes.some((outcome) => outcome.scenario === scenario))
      await save(scenario, { status: "NOT_EXECUTED", reason: blocker ?? "NOT_AVAILABLE" });
  }
  await save("real-parallel-execution", { source: "ADAPTER_CALL_INTERVALS", overlap,
    status: overlap ? "OBSERVED" : "NOT_OBSERVED", limitation: "No prueba concurrencia interna del proveedor." });
  await save("prompt-budget", { maximum: 12, ownPrompts: prompts.length, plannerPrompts: 0, peakOwnPrompts: peak,
    retryEvents: prompts.flatMap(({ retries }) => typeof retries === "number" ? [retries] : []),
    delegatedSessions: null, blocker, outcomes, elapsedMs: Date.now() - started });
  await adapter?.close();
  await db.$disconnect();
  console.log(JSON.stringify({ outcomes, blocker, prompts: prompts.length, peak }));
}
