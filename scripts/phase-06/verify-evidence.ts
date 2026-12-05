import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { createLocalOnlyFetch } from "@multi-agent-platform/opencode-adapter";

const directory = resolve(import.meta.dirname, "../../artifacts");
const path = (name: string) => resolve(directory, `phase-06-${name}.json`);
const load = async (name: string) => JSON.parse(await readFile(path(name), "utf8"));
const checks = [];
const allSessions = new Set<string>();
const budget = await load("prompt-budget");
const client = process.argv.includes("--observe-owned-sessions") ? await (async () => {
  const endpoint = await Service.ensure({ version: (v) => v.startsWith("2.") });
  return OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint), fetch: createLocalOnlyFetch(fetch) });
})() : null;
const until = () => ({ signal: AbortSignal.timeout(5000) });
let promptMessages = 0;
let retryLogs = 0;
let retryEvents = 0;
for (const [name, expectedTypes] of [
  ["sequential", ["FINDING", "PROPOSAL", "REVIEW_RESULT"]],
  ["network", ["QUESTION", "ANSWER", "REVIEW_RESULT"]],
] as const) {
  const file = `${name}-collaboration`;
  const result = await load(file);
  assert.equal(result.status, "COMPLETED");
  assert(result.leaseReleased);
  assert.deepEqual(result.entries.map((entry: { kind: string }) => entry.kind), expectedTypes);
  const verification: { sessionId: string; agent: string; version: number; model: unknown; entryId: string; sequence: number; replyToId: string | null }[] = [];
  for (const [index, turn] of result.checkpoint.entries()) {
    assert(!allSessions.has(turn.sessionId));
    allSessions.add(turn.sessionId);
    const posted = result.entries[index];
    assert.equal(posted.sessionId, turn.sessionId);
    assert.equal(posted.id, turn.entryId);
    assert.equal(posted.evidence[0].id, result.snapshot.evidenceId);
    assert.equal(posted.payload.marker, result.snapshot.marker);
    const participant = result.participants.find((item: { id: string }) => item.id === turn.participantId);
    assert.equal(turn.versionId, participant.snapshot.versionId);
    if (index > 0) {
      assert.equal(posted.replyToId, result.entries[index - 1].id);
      assert(turn.context.some((message: { id: string; content: string }) => message.id === posted.replyToId
        && message.content.includes(result.snapshot.marker)));
    }
    verification.push({ sessionId: turn.sessionId, agent: `map-project-${participant.snapshot.slug}`,
      version: participant.snapshot.version, model: turn.effective, entryId: posted.id, sequence: posted.sequence, replyToId: posted.replyToId });
  }
  const review = result.entries[2];
  assert.equal(result.participants.find((item: { id: string }) => item.id === review.participantId).role, "VERIFIER");
  assert(review.payload.verdict);
  if (client) {
    const catalog = await client.session.list({ search: result.executionId, limit: 12 }, until());
    const owned = catalog.data.filter((session) => new RegExp(`^${result.executionId}-[123]$`, "u").test(session.title ?? ""));
    const inspected = [];
    for (const session of owned) {
      const context = await client.session.context({ sessionID: session.id }, until());
      const prompts = context.filter(({ type }) => type === "user").length;
      const toolCalls = context.flatMap((message) => message.type === "assistant"
        ? message.content.flatMap((part) => part.type === "tool" ? [part.name] : []) : []);
      assert.deepEqual(toolCalls, []);
      promptMessages += prompts;
      const expected = verification.find(({ sessionId }) => sessionId === session.id);
      if (expected) assert.equal(session.agent, expected.agent);
      let retries = 0;
      try {
        for await (const event of client.session.log({ sessionID: session.id, follow: false }, until()))
          if (event.type === "session.retry.scheduled") retries++;
        retryLogs++;
        retryEvents += retries;
      } catch { /* El log histórico no es requisito del contexto persistido. */ }
      inspected.push({ id: session.id, agent: session.agent, prompts, toolCalls, accepted: Boolean(expected) });
    }
    result.observedSessions = inspected;
    await writeFile(path(file), `${JSON.stringify(result, null, 2)}\n`);
  } else {
    assert(Array.isArray(result.observedSessions));
    for (const item of verification) assert(result.observedSessions.some((session: { id: string; agent: string }) =>
      session.id === item.sessionId && session.agent === item.agent));
  }
  checks.push({ pattern: result.snapshot.mode, executionId: result.executionId, review: review.payload.verdict,
    correctionReservations: result.promptReservations - result.entries.length, turns: verification });
}
assert.equal(allSessions.size, 6);
assert(budget.reservedPrompts <= budget.maximumOwnPrompts);
if (client) {
  assert.equal(promptMessages, budget.reservedPrompts);
  await writeFile(path("prompt-budget"), `${JSON.stringify({ ...budget, observedOwnPrompts: promptMessages,
    observedRetries: retryEvents, retryLogs }, null, 2)}\n`);
}
await writeFile(path("review-cycle"), `${JSON.stringify({ source: "REAL_OPENCODE_AND_POSTGRES", status: "VERIFIED", checks,
  limitation: "Los intentos rechazados por contrato no publicaron; no se ejecutó una corrección semántica solicitada por un veredicto." }, null, 2)}\n`);
for (const name of ["blackboard-persistence", "message-protocol", "context-selection", "concurrency-recovery", "security-validation"])
  assert(typeof (await load(name)).status === "string");
console.log("Nueve artefactos: secuencias, identidades, transferencia, revisión y presupuesto comprobados.");
