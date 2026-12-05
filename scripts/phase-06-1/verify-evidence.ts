import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { createLocalOnlyFetch } from "@multi-agent-platform/opencode-adapter";
import { digest } from "@multi-agent-platform/core/specialist-compiler";

const root = resolve(import.meta.dirname, "../../artifacts");
const file = (name: string) => resolve(root, `phase-06-1-${name}.json`);
const load = async (name: string) => JSON.parse(await readFile(file(name), "utf8"));
const semantic = await load("semantic-review");
const cycle = await load("correction-cycle");
const conflicts = await load("decision-conflicts");
const resolution = await load("conflict-resolution");
const machine = await load("turn-state-machine");
const revocation = await load("revocation-evidence");
const recovery = await load("recovery-evidence");
const budget = await load("prompt-budget");
assert.equal(semantic.originalSource, "CONTROLLED_SYNTHETIC");
assert.equal(digest(semantic.evidence.observations), semantic.evidence.digest);
assert.equal(semantic.verdict.verdict, "CHANGES_REQUESTED");
const [feedback, correction, again] = cycle.turns;
assert.equal(feedback.result.payload.reviewedId, semantic.original.id);
assert.equal(correction.inputId, feedback.result.id);
assert.equal(correction.result.payload.feedbackId, feedback.result.id);
assert.equal(correction.result.payload.originalId, semantic.original.id);
assert.equal(again.inputId, correction.result.id);
assert.equal(again.result.payload.reviewedId, correction.result.id);
assert.equal(again.result.payload.verdict, "APPROVED");
assert.equal(cycle.cycle.round, 1);
assert.equal(cycle.cycle.status, "APPROVED");
assert.equal(feedback.participantId, again.participantId);
assert.notEqual(feedback.participantId, correction.participantId);
assert.equal(correction.context.context.messages.find((item: { id: string }) => item.id === feedback.result.id).content,
  JSON.stringify(feedback.result.payload));
assert.equal(conflicts.source, "POSTGRES_SIMULATED_ENGINE");
assert.equal(conflicts.data.proposals.length, 2);
assert.equal(conflicts.data.effective.entry.payload.supersedesId, conflicts.data.before.entryId);
assert.equal(resolution.proposed.status, "RESOLUTION_PROPOSED");
assert.equal(resolution.before, 0);
assert.equal(resolution.final.status, "RESOLVED");
assert.equal(resolution.approvalSource, "AUTHORIZED_TEST_ACTOR");
assert.equal(resolution.effective.entry.authorType, "USER");
assert.equal(resolution.effective.entry.replyToId, resolution.proposed.proposalId);
assert.equal(machine.source, "POSTGRES_SIMULATED_ENGINE");
assert.equal(machine.data.turns[2].dependencyId, machine.data.turns[1].id);
assert.equal(revocation.data.turn.resultId, null);
assert.equal(revocation.data.turn.interruption, "CONFIRMED");
assert.equal(revocation.data.activeSessionId, null);
assert.equal(recovery.data.previousInterruption, "UNCONFIRMED");
assert.equal(recovery.data.status, "BLOCKED");
assert(recovery.data.noNewPromptAfterRevocation);
assert.equal(recovery.data.activeSessionId, null);
assert.equal(recovery.recoveredTurns.length, 2);
for (const item of recovery.recoveredTurns) {
  assert.equal(item.status, "COMPLETED");
  assert.deepEqual(item.acceptedBefore, item.acceptedAfter.slice(0, item.acceptedBefore.length));
}
for (const resource of ["MEMBERSHIP", "WORKSPACE", "PROJECT", "TASK", "ASSIGNMENT", "GRANT"])
  assert(revocation.cases.some((item: { resource: string; resultId: string | null; interruption: string; originalRetained: boolean }) =>
    item.resource === resource && item.resultId === null && item.interruption === "CONFIRMED" && item.originalRetained));
assert(revocation.cases.some((item: { resource: string; resultId: string | null; originalRetained: boolean }) =>
  item.resource === "CONCURRENT_COMMIT" && item.resultId === null && item.originalRetained));

type Turn = {
  sessionId: string; status: string; context: unknown; contextDigest: string; model: unknown;
  participant: { snapshot: { slug: string; version: number; versionId: string } };
};
const rejected = cycle.previousAttempt.turns.find((turn: Turn) => turn.status === "BLOCKED");
const turns: Turn[] = [feedback, correction, again, ...resolution.turns, rejected];
assert.equal(new Set(turns.map(({ sessionId }) => sessionId)).size, turns.length);
for (const turn of turns) {
  assert.equal(digest(turn.context), turn.contextDigest);
  assert(turn.participant.snapshot.versionId);
}
assert(budget.reserved <= budget.maximumOwnPrompts);
assert.equal(budget.reserved, turns.length);

if (process.argv.includes("--observe-owned-sessions")) {
  const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
  const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint), fetch: createLocalOnlyFetch(fetch) });
  const timeout = () => ({ signal: AbortSignal.timeout(5000) });
  const lists = await Promise.all([cycle.executionId, resolution.executionId].map((id: string) =>
    client.session.list({ search: id, limit: 16 }, timeout())));
  const sessions = lists.flatMap(({ data }) => [...data]);
  const observed = [];
  for (const turn of turns) {
    const session = sessions.find(({ id }) => id === turn.sessionId);
    assert.equal(session?.agent, `map-project-${turn.participant.snapshot.slug}`);
    const context = await client.session.context({ sessionID: turn.sessionId }, timeout());
    const prompts = context.filter(({ type }) => type === "user");
    const toolCalls = context.flatMap((message) => message.type === "assistant"
      ? message.content.filter((part) => part.type === "tool") : []);
    assert.equal(prompts.length, 1);
    assert.equal(toolCalls.length, 0);
    const assistant = context.findLast((message) => message.type === "assistant");
    assert(assistant);
    let retries = 0;
    let logObserved = false;
    try {
      for await (const event of client.session.log({ sessionID: turn.sessionId, follow: false }, timeout())) {
        if (event.type === "session.retry.scheduled") retries++;
      }
      logObserved = true;
    } catch { /* La ausencia de log no equivale a cero solicitudes internas. */ }
    observed.push({ sessionId: turn.sessionId, agent: session.agent, ownPrompts: prompts.length,
      toolCalls: toolCalls.length, retries, logObserved, accepted: turn.status === "COMPLETED" });
  }
  const observation = { ...budget, observed, observedOwnPrompts: observed.reduce((sum, item) => sum + item.ownPrompts, 0),
    observedRetries: observed.reduce((sum, item) => sum + item.retries, 0),
    retryLogs: observed.filter(({ logObserved }) => logObserved).length, observedDelegations: 0 };
  await writeFile(file("prompt-budget"), `${JSON.stringify(observation, null, 2)}\n`);
} else {
  assert.equal(budget.observedOwnPrompts, budget.reserved);
  for (const turn of turns) assert(budget.observed.some((session: { sessionId: string; agent: string; toolCalls: number }) =>
    session.sessionId === turn.sessionId && session.agent === `map-project-${turn.participant.snapshot.slug}` && session.toolCalls === 0));
}
console.log("Ocho artefactos verificados: feedback, corrección, decisión, lease, revocación y cinco prompts propios.");
