import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";

const folder = resolve(import.meta.dirname, "../../artifacts");
const read = async (name: string) => JSON.parse(await readFile(resolve(folder, `phase-07-${name}.json`), "utf8"));
const plan = await read("plan-generation");
const selection = await read("agent-selection");
const approval = await read("plan-approval");
const validation = await read("plan-validation");
const scheduler = await read("scheduler-validation");
const blackboard = await read("blackboard-integration");
const security = await read("security-validation");
const recovery = await read("recovery-cancellation");
const budget = await read("prompt-budget");
const parallel = await read("real-parallel-execution");
assert.equal(plan.source, "POSTGRES_SIMULATED_ENGINE");
const document = planDocument.parse(plan.data.document);
assert.equal(plan.data.digest, digest(document));
assert.deepEqual(selection.data.pins, document.pins);
assert.equal(approval.data.digest, plan.data.digest);
assert.equal(approval.data.id, plan.data.planId);
assert(approval.data.approvedAt);
assert.equal(validation.data.status, "INVALID");
assert(validation.data.errors.includes("PROMPT_BUDGET"));
assert.equal(scheduler.data.attemptedClaims, 3);
assert.equal(new Set(scheduler.data.successfulClaims).size, 2);
assert(scheduler.data.thirdClaimAfterRelease && !scheduler.data.successfulClaims.includes(scheduler.data.thirdClaimAfterRelease));
assert.deepEqual(scheduler.data.simulatedPromptKinds.slice(0, 2), ["WORK", "WORK"]);
assert.equal(blackboard.data.execution.executionState, "COMPLETED");
assert(Object.values(security.data).every((value) => value === true));
assert.equal(recovery.data.cancellation.executionState, "CANCELLED");
assert.equal(recovery.data.cancellation.reserved, 0);
assert.equal(recovery.data.recovery.errorCode, "MODEL_OUTCOME_UNCERTAIN");
assert.equal(recovery.data.recovery.prompts, 1);
assert.equal(recovery.data.recovery.stopped, 1);
assert(recovery.data.recovery.rejectedLateResult && recovery.data.recovery.leaseReleased);

type Turn = { id: string; kind: string; participantId: string; executionId: string; sessionId: string;
  resultId: string; contextDigest: string; context: { context: { messages: { id: string }[] } } };
type Prompt = { sessionId: string; startedAt: number; endedAt: number; model: { providerID: string; id: string } };
const sessions = new Set<string>();
const intervals = new Map<string, Prompt>();
const executionIds: string[] = [];
for (const [name, size] of [["multiproject-orchestration", 2], ["single-project-orchestration", 1]] as const) {
  const run = await read(name);
  assert.equal(run.source, "OPENCODE_ADAPTER_AND_POSTGRES");
  assert.equal(run.result.executionState, "COMPLETED");
  executionIds.push(...run.result.executions.map(({ id }: { id: string }) => id));
  assert.equal(run.plan.digest, digest(run.plan.document));
  assert.equal(run.approval.digest, run.plan.digest);
  assert.equal(run.approval.actor, "OWNER_TEST_FIXTURE");
  assert.equal(run.plan.document.units.length, size);
  assert.equal(new Set(run.plan.document.units.map(({ projectId }: { projectId: string }) => projectId)).size, size);
  assert.equal(run.turns.length, size * 2);
  const turns: Turn[] = run.turns;
  for (const turn of turns) {
    assert(!sessions.has(turn.sessionId));
    sessions.add(turn.sessionId);
    assert.equal(digest(turn.context), turn.contextDigest);
    const outcome = run.entries.find(({ id }: { id: string }) => id === turn.resultId);
    assert.equal(outcome.participantId, turn.participantId);
    if (turn.kind === "VERIFY") {
      const original = turns.find(({ executionId, kind }) => executionId === turn.executionId && kind === "WORK");
      assert(original && original.participantId !== turn.participantId);
      assert.equal(outcome.payload.reviewedId, original.resultId);
      assert.equal(outcome.payload.verdict, "APPROVED");
      assert(turn.context.context.messages.some(({ id }) => id === original.resultId));
    }
  }
  for (const prompt of run.prompts as Prompt[]) {
    assert(sessions.has(prompt.sessionId));
    assert(prompt.startedAt < prompt.endedAt);
    assert(prompt.model?.providerID && prompt.model.id);
    intervals.set(prompt.sessionId, prompt);
  }
}
assert.equal(sessions.size, budget.ownPrompts);
assert.equal(intervals.size, budget.ownPrompts);
assert(budget.ownPrompts <= budget.maximum && budget.peakOwnPrompts <= 2);
assert.equal(parallel.status, "OBSERVED");
const concurrent = (parallel.overlap.sessions as string[]).map((id) => intervals.get(id)!);
assert.equal(concurrent.length, 2);
assert.equal(parallel.overlap.start, Math.max(...concurrent.map(({ startedAt }) => startedAt)));
assert.equal(parallel.overlap.end, Math.min(...concurrent.map(({ endedAt }) => endedAt)));
assert(parallel.overlap.end > parallel.overlap.start);
if (process.argv.includes("--observe-owned-sessions")) {
  const [{ OpenCode }, { Service }, { createLocalOnlyFetch }] = await Promise.all([
    import("@opencode/client"), import("@opencode/client/service"), import("@multi-agent-platform/opencode-adapter"),
  ]);
  const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
  const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint), fetch: createLocalOnlyFetch(fetch) });
  const deadline = () => ({ signal: AbortSignal.timeout(5000) });
  const summaries = [];
  for (const id of executionIds) summaries.push(...(await client.session.list({ search: id, limit: 12 }, deadline())).data);
  const observed = [];
  for (const sessionId of sessions) {
    const session = summaries.find(({ id }) => id === sessionId);
    assert(session && session.agent?.startsWith("map-project-"));
    const messages = await client.session.context({ sessionID: sessionId }, deadline());
    const prompts = messages.filter(({ type }) => type === "user").length;
    const toolCalls = messages.flatMap((message) => message.type === "assistant"
      ? message.content.filter((part) => part.type === "tool") : []).length;
    assert.equal(prompts, 1);
    assert.equal(toolCalls, 0);
    observed.push({ sessionId, agent: session.agent, prompts, toolCalls });
  }
  await writeFile(resolve(folder, "phase-07-prompt-budget.json"), `${JSON.stringify({
    ...budget, delegatedSessions: 0, sessionObservation: "OWN_CONTEXTS_NO_TOOL_CALLS", observed,
  }, null, 2)}\n`);
} else if (budget.observed) {
  assert.equal(budget.observed.length, sessions.size);
  assert(budget.observed.every((record: { sessionId: string; prompts: number; toolCalls: number }) =>
    sessions.has(record.sessionId) && record.prompts === 1 && record.toolCalls === 0));
}
console.log("Doce artefactos verificados: planificación, ejecución, revisión, concurrencia y presupuesto.");
