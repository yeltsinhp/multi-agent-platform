import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const folder = resolve(import.meta.dirname, "../../artifacts");
const read = async (suffix: string) => JSON.parse(await readFile(resolve(folder, `phase-06-3-${suffix}.json`), "utf8"));
const recovery = await read("legacy-recovery");
const concurrency = await read("multi-author-concurrency");
const regression = await read("final-regression");
type Entry = { id: string; sequence: number; authorId: string; participantId: string; sessionId: string; payload: { decision: { scopeKey: string } } };
type Participant = { id: string; manifestId: string; snapshot: { versionId: string; manifestDigest: string } };

assert.equal(recovery.source, "POSTGRES_SIMULATED_ENGINE");
assert.equal(recovery.format, "PHASE_06_CHECKPOINT_V1");
assert.equal(recovery.turnsSkipped, 2);
assert.equal(recovery.simulatedPrompts.length, 1);
assert.equal(recovery.checkpointAfter.length, 3);
assert.deepEqual(recovery.checkpointBefore, recovery.checkpointAfter.slice(0, 2));
const prior = (recovery.publishedBefore as Entry[]).map(({ id }) => id);
assert.deepEqual(recovery.simulatedPrompts[0].references, prior);
assert.deepEqual(recovery.priorTurns.map((turn: { resultId: string; source: string; status: string }) => {
  assert.equal(turn.source, "HISTORICAL_CHECKPOINT");
  assert.equal(turn.status, "COMPLETED");
  return turn.resultId;
}), prior);
assert.equal(recovery.recoveredTurn.resultId, recovery.newPublication.id);
assert.equal(recovery.newPublication.replyToId, prior[1]);
assert.equal(recovery.newPublication.sessionId, recovery.simulatedPrompts[0].sessionId);
assert.match(recovery.newPublication.sessionId, /^simulated-/u);
assert.equal(recovery.final.status, "COMPLETED");
assert(recovery.final.leaseReleased && recovery.final.activeSessionCleared && recovery.final.reclaimed && recovery.final.previousLeaseRejected);
for (const check of ["HISTORICAL_CHECKPOINT_INCOMPLETE", "HISTORICAL_CHECKPOINT_INVALID", "LEASE_OR_CANCEL",
  "PIN_REVOKED", "LATE_OLD_LEASE_RESULT_REJECTED"]) assert(recovery.security.includes(check));

assert.equal(concurrency.source, "POSTGRES_SIMULATED_ENGINE");
assert.equal(concurrency.concurrentTransactions, 4);
const participants: Participant[] = concurrency.participants;
assert.equal(new Set(participants.map(({ id }) => id)).size, 4);
assert.equal(new Set(participants.map(({ snapshot }) => snapshot.versionId)).size, 4);
assert(participants.every(({ manifestId, snapshot }) => manifestId && snapshot.manifestDigest));
const entries: Entry[] = concurrency.concurrent;
assert.equal(entries.length, 4);
assert.deepEqual(entries.map(({ authorId }) => authorId).sort(), participants.map(({ id }) => id).sort());
assert(entries.every(({ authorId, participantId, payload, sessionId }) => authorId === participantId
  && payload.decision.scopeKey === concurrency.decisionKey && sessionId.startsWith("simulated-")));
assert.equal(new Set(entries.map(({ sequence }) => sequence)).size, 4);
assert.equal(concurrency.replayId, entries[0]!.id);
assert.equal(concurrency.conflict.status, "RESOLVED");
assert.equal(concurrency.conflict.revision, 4);
const lastRevision = concurrency.conflict.revisions.at(-1);
assert.equal(lastRevision.previousProposalId, concurrency.staleProposalId);
assert.deepEqual([...new Set<string>(lastRevision.edges.flat())].sort(),
  [...entries.map(({ id }) => id), concurrency.additional.id].sort());
assert.equal(concurrency.effective.entry.authorType, "USER");
assert.equal(concurrency.effective.entry.authorId, concurrency.conflict.resolvedById);
assert.equal(concurrency.effective.entry.replyToId, concurrency.conflict.proposalId);
for (const flag of ["staleResolutionRejected", "spoofingRejected", "crossWorkspaceRejected", "disabledRejected",
  "revokedRejected", "staleLeaseRejected", "memberApprovalRejected"]) assert.equal(concurrency.tests[flag], true);
assert.equal(concurrency.tests.effectiveBeforeApproval, 0);
assert.equal(concurrency.tests.effectiveAfterApproval, 1);

assert.equal(regression.realPrompts, 0);
assert.equal(regression.migrations, 12);
assert.deepEqual(regression.previousArtifacts, [9, 8, 8]);
assert.equal(regression.audit.high, 3);
assert.equal(regression.audit.exitCode, 1);
for (const name of ["docker", "db:check:test", "db:generate", "db:migrate", "db:migrate:test", "typecheck", "lint",
  "test", "test:integration", "build", "test:http", "test:e2e", "evidencia06", "evidencia061", "evidencia062", "git"]) {
  const entry = regression.commands.find((command: { name: string }) => command.name === name);
  assert.equal(entry?.exitCode, 0, name);
  assert(entry.elapsedMs >= 0, name);
}
assert(regression.tests.unit.passed >= 126);
assert.equal(regression.tests.unit.skipped, 1);
assert(regression.tests.integration.passed >= 76);
assert(regression.tests.http.passed >= 16);
assert(regression.tests.playwright.passed >= 6);
console.log("Tres artefactos verificados: reanudación legada, concurrencia multi-autor y regresión sin IA real.");
