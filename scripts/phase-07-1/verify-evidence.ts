import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";

async function read(name: string) {
  return JSON.parse(await readFile(`artifacts/phase-07-1-${name}.json`, "utf8"));
}

async function simulated(name: string) {
  const evidence = await read(name);
  assert.equal(evidence.source, "POSTGRES_SIMULATED_ENGINE");
  return evidence.data;
}

const scope = await simulated("scope-inference");
assert.equal(scope.initial.request.targetProjectId, undefined);
assert.equal(scope.initial.inferredScope.origin, scope.inferred.origin);
const candidates: { projectId: string | null; externalId: string | null; path: string[];
  relations: unknown[]; classification: string; authorized: boolean; impactReportId: string | null }[] = scope.inferred.candidates;
assert.ok(candidates.some((item) => item.path.length === 2 && item.relations.length === 1 && item.authorized && item.impactReportId));
assert.ok(candidates.some((item) => item.path.length === 3 && item.relations.length === 2 && !item.authorized && item.impactReportId));
assert.ok(candidates.some((item) => item.classification === "NO_IDENTIFIED_IMPACT" && scope.excluded.includes(item.projectId)));
assert.ok(candidates.some((item) => item.externalId && !item.authorized));
const team = await simulated("dynamic-agent-selection");
assert.equal(team.before, 0);
assert.equal(new Set(team.after.map((item: { assignmentId: string }) => item.assignmentId)).size, 4);
assert.equal(team.after.filter((item: { role: string }) => item.role === "VERIFIER").length, 2);
assert.match(team.digest, /^[a-f0-9]{64}$/u);

for (const [name, kind] of [["coordinated-delegation", "DELEGATION_REQUEST"], ["network-requests", "QUESTION"]]) {
  const trace = await simulated(name!);
  assert.equal(trace.result, "COMPLETED");
  assert.equal(trace.request.kind, kind);
  assert.equal(trace.request.visibility, "DIRECTED");
  assert.equal(trace.request.recipients.length, 1);
  assert.ok(trace.continuationContext.ids.includes(trace.child.result));
  if (kind === "QUESTION") {
    assert.equal(trace.answer.replyToId, trace.request.id);
    assert.equal(trace.answer.correlationId, trace.request.correlationId);
    assert.deepEqual(trace.answer.recipients.map((item: { participantId: string }) => item.participantId), [trace.request.participantId]);
  }
}

const pause = await simulated("pause-resume");
assert.equal(pause.paused, "PAUSED");
assert.equal(pause.reservedBefore, pause.reservedAfter);
assert.equal(pause.terminal, "COMPLETED");
const revocations: { name: string; status: string; published: number; beforeClaim: string | null;
  unrelatedSessionPreserved: boolean }[] =
  await simulated("revocation-matrix");
for (const name of ["membership", "project", "participant", "assignment", "consent", "share", "grant", "permissions"]) {
  assert.ok(revocations.some((item) => item.name === name && item.status === "BLOCKED" && item.published === 0 && item.unrelatedSessionPreserved));
}
assert.equal(revocations.find(({ name }) => name === "membership")?.beforeClaim, "NO_CLAIM");
const synthesis = await simulated("final-synthesis");
assert.equal(synthesis.outcome, "COMPLETED");
assert.deepEqual(synthesis.criteriaPending, []);
assert.equal(synthesis.units.length, 2);
assert.ok(synthesis.units.every((unit: { verification: string; resultId: string; reviewId: string }) =>
  unit.verification === "SATISFIED" && unit.resultId && unit.reviewId));

const real = await read("dependent-unit-transfer");
assert.equal(real.source, "OPENCODE_ADAPTER_AND_POSTGRES");
assert.equal(real.participantsBeforeApproval, 0);
assert.equal(digest(real.plan.document), real.approval.digest);
assert.equal(real.result.digest, real.approval.digest);
assert.equal(real.result.executionState, "COMPLETED");
assert.equal(real.result.synthesis.outcome, "COMPLETED");
assert.equal(real.previousAttempt.result.executionState, "BLOCKED");
assert.ok(real.previousAttempt.result.executions.some((job: { errorCode: string }) => job.errorCode === "MODEL_REQUEST_LIMIT"));
assert.ok(real.previousAttempt.result.executions.some((job: { status: string; modelRequestCount: number }) =>
  job.status === "PENDING" && job.modelRequestCount === 0));
const document = planDocument.parse(real.plan.document);
const [source, target] = document.units;
assert.ok(source && target && source.projectId !== target.projectId && target.dependencies.includes(source.id));
for (const unit of document.units) {
  const accepted = real.result.accepted.find((item: { unitId: string }) => item.unitId === unit.id);
  const work = real.turns.find((item: { resultId: string }) => item.resultId === accepted.result);
  const review = real.turns.find((item: { resultId: string }) => item.resultId === accepted.review);
  const result = real.entries.find((item: { id: string }) => item.id === accepted.result);
  const verdict = real.entries.find((item: { id: string }) => item.id === accepted.review);
  assert.equal(work.participantId, unit.participantId);
  assert.equal(review.participantId, unit.reviewerId);
  assert.notEqual(work.participantId, review.participantId);
  assert.equal(verdict.payload.verdict, "APPROVED");
  assert.equal(verdict.payload.reviewedId, result.id);
  assert.equal(work.contextDigest, digest(work.context));
  assert.equal(review.contextDigest, digest(review.context));
  if (unit.id === target.id) {
    const prior = real.result.accepted.find((item: { unitId: string }) => item.unitId === source.id);
    const messages: { id: string; content: string }[] = work.context.context.messages;
    assert.equal(JSON.parse(messages.find(({ id }) => id === prior.result)!.content).content,
      real.entries.find(({ id }: { id: string }) => id === prior.result).payload.content);
    const priorVerdict = JSON.parse(messages.find(({ id }) => id === prior.review)!.content);
    assert.equal(priorVerdict.verdict, "APPROVED");
    assert.equal(priorVerdict.reviewedId, prior.result);
    const authorizedEvidence = [work.context.evidence, ...work.context.additionalEvidence];
    assert.ok(authorizedEvidence.some((evidence: { projectId: string }) => evidence.projectId === source.projectId));
    assert.ok(authorizedEvidence.some((evidence: { projectId: string }) => evidence.projectId === target.projectId));
  }
}

const budget = await read("prompt-budget");
const sessions: { sessionId: string; startedAt: number; completedAt: number }[] = budget.prompts;
assert.equal(budget.status, "COMPLETED");
assert.equal(budget.blocker, null);
assert.equal(budget.plannerPrompts, 0);
assert.equal(sessions.length, budget.ownPrompts);
assert.ok(sessions.length <= budget.maximum && budget.maximum === 8);
assert.equal(new Set(sessions.map(({ sessionId }) => sessionId)).size, sessions.length);
assert.deepEqual(new Set(sessions.map(({ sessionId }) => sessionId)),
  new Set([...real.turns, ...real.previousAttempt.turns].flatMap((turn) => turn.sessionId ? [turn.sessionId] : [])));
let peak = 0;
for (const session of sessions) {
  assert.ok(session.completedAt > session.startedAt);
  peak = Math.max(peak, sessions.filter(({ startedAt, completedAt }) =>
    startedAt <= session.startedAt && completedAt > session.startedAt).length);
}
assert.equal(peak, budget.peakOwnPrompts);
assert.ok(peak <= 2);
console.log(`Nueve artefactos verificados sin IA: ${sessions.length} prompts, pico ${peak}, resultados y revisiones rastreados.`);
