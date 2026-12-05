import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function read(name: string) {
  return JSON.parse(await readFile(`artifacts/phase-07-2-${name}.json`, "utf8"));
}

async function simulated(name: string) {
  const evidence = await read(name);
  assert.equal(evidence.source, "POSTGRES_SIMULATED_ENGINE");
  return evidence.data;
}

const races = await simulated("revocation-races");
const losing = races.find((item: { scenario: string }) => item.scenario === "WORKSPACE_ARCHIVED_AT_PUBLICATION");
assert.equal(losing.database.order, "REVOCATION_FIRST");
assert.equal(losing.database.waitObserved, true);
assert.notEqual(losing.database.blocker, losing.database.waiting);
assert.equal(losing.published, 0);
assert.equal(losing.reserved, 1);
const winning = races.find((item: { scenario: string }) => item.scenario === "PUBLICATION_ORDERED_FIRST");
assert.equal(winning.database.order, "PUBLICATION_FIRST");
assert.equal(winning.database.waitObserved, true);
assert.equal(new Set([winning.database.gatePid, winning.database.workerPid, winning.database.revokerPid]).size, 3);
assert.equal(winning.published, 1);
const before = races.find((item: { scenario: string }) => item.scenario === "LOCAL_GRANT_BEFORE_SEND");
assert.equal(before.reserved, 0);
assert.equal(before.leaseReleased, true);
const after = races.find((item: { scenario: string }) => item.scenario === "CONSENT_AFTER_RESPONSE");
assert.equal(after.uncertain.reconciliation.length, 1);
assert.deepEqual(after.reconciled.reconciliation, []);
assert.equal(after.reserved, 1);
const pausedRevocation = races.find((item: { scenario: string }) => item.scenario === "CONSENT_WHILE_PAUSED");
assert.equal(pausedRevocation.resumeRejected, true);
assert.equal(pausedRevocation.accepted.length, 1);
const staleLease = races.find((item: { scenario: string }) => item.scenario === "EXPIRED_LEASE");
assert.equal(staleLease.leaseReplaced, true);
assert.equal(staleLease.replacementPreserved, true);
assert.equal(staleLease.published, 0);

const matrix = await simulated("acceptance-criteria");
assert.equal(matrix.synthesis.outcome, "PARTIAL");
assert.equal(matrix.synthesis.units[0].verification, "SATISFIED");
assert.equal(matrix.accepted.length, 1);
const criteria: { id: string; status: string; required: boolean; evidenceType: string; evaluations: {
  publicationId: string; reviewId: string; evidence: unknown[];
}[] }[] = matrix.synthesis.criteria;
assert.equal(new Set(criteria.map(({ id }) => id)).size, criteria.length);
assert.ok(criteria.some(({ status, required, evidenceType }) => status === "INSUFFICIENT_EVIDENCE" && required && evidenceType === "RUNTIME"));
assert.ok(criteria.some(({ status, required }) => status === "NOT_SATISFIED" && !required));
assert.ok(criteria.some(({ status }) => status === "PENDING"));
for (const criterion of criteria) {
  assert.equal(criterion.evaluations[0]?.publicationId, matrix.accepted[0].result);
  assert.equal(criterion.evaluations[0]?.reviewId, matrix.accepted[0].review);
}

const graph = await simulated("blocked-dependencies");
assert.equal(graph.synthesis.outcome, "PARTIAL");
assert.equal(graph.synthesis.budget.used, 4);
for (const id of ["middle", "leaf"]) {
  const unit = graph.synthesis.units.find((item: { unitId: string }) => item.unitId === id);
  assert.equal(unit.reason, "DEPENDENCY_BLOCKED");
  assert.deepEqual(unit.causes, [{ unitId: "unit-1", reason: "MODEL_REQUEST_LIMIT" }]);
}
assert.ok(graph.synthesis.units.some((unit: { unitId: string; resultId?: string }) => unit.unitId === "independent" && unit.resultId));
const synthesis = await simulated("partial-synthesis");
assert.equal(synthesis.paused.outcome, "PAUSED");
assert.equal(synthesis.paused.provisional, true);
assert.equal(synthesis.paused.budget.used, 4);
assert.deepEqual(synthesis.history[0].value, synthesis.paused);
assert.equal(synthesis.completed.outcome, "COMPLETED");
assert.equal(synthesis.completed.budget.used, 6);
assert.ok(synthesis.completed.criteria.some((item: { required: boolean; status: string }) => !item.required && item.status === "NOT_SATISFIED"));
assert.notEqual(synthesis.reviews[0].inputId, synthesis.reviews[1].inputId);

const feedback = await simulated("feedback-regression");
const historical = JSON.parse(await readFile("artifacts/phase-07-1-dependent-unit-transfer.json", "utf8")).previousAttempt;
assert.equal(feedback.historical.planId, historical.plan.id);
assert.equal(feedback.historical.limit, 2);
assert.equal(feedback.simulation.planId, graph.planId);
assert.deepEqual(feedback.simulation.turns.map((turn: { kind: string }) => turn.kind), ["WORK", "VERIFY", "CORRECT"]);
assert.equal(feedback.simulation.turns[2].attempt, 0);
assert.equal(feedback.simulation.turns[2].errorCode, "MODEL_REQUEST_LIMIT");

const final = await read("final-regression");
assert.equal(final.source, "LOCAL_TEST_COMMANDS");
assert.equal(final.newRealPrompts, 0);
assert.equal(final.previousArtifactCount, 49);
for (const command of ["typecheck", "lint", "test", "test:integration", "build", "test:http", "test:e2e", "git diff --check"]) {
  const run = final.commands.find((entry: { command: string }) => entry.command === command);
  assert.equal(run.exitCode, 0, command);
  assert.ok(run.elapsedMs >= 0, command);
}
console.log("Seis artefactos comprobados sin IA: ordenación PostgreSQL, criterios, dependencias, síntesis, feedback y regresión.");
