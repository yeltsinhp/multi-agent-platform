import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (name: string) => JSON.parse(await readFile(`artifacts/phase-08-1-${name}.json`, "utf8"));
const matrix = await read("universal-recovery-matrix");
assert.equal(matrix.source, "SIMULATED_ENGINE_POSTGRESQL");
assert.deepEqual(matrix.rows.map((row: { family: string }) => row.family), ["PROJECT", "ECOSYSTEM", "IMPACT", "COLLABORATION", "ORCHESTRATION"]);
for (const [index, [before, after]] of [[2, 4], [2, 3], [1, 2], [2, 4], [2, 3]].entries()) {
  const row = matrix.rows[index];
  assert.equal(row.status, "COMPLETED");
  assert.equal(row.leaseReleased, true);
  assert.equal(row.budgetBefore, before);
  assert.equal(row.budgetAfter, after);
  assert.ok(row.executionId);
}
assert.equal(matrix.rows[2].inputPreserved, true);
for (const [name, index] of [["blackboard-recovery", 3], ["orchestrator-recovery", 4]] as const) {
  const file = await read(name);
  assert.equal(file.source, matrix.source);
  assert.deepEqual(file.data, matrix.rows[index]);
  assert.equal(file.data.authorizations, 1);
  assert.equal(file.data.reconciled, true);
  assert.equal(file.data.modelUnavailableRejected, true);
  assert.equal(file.data.revokedGrantRejected, true);
  assert.ok(file.data.reused);
  if (index === 3) {
    assert.equal(file.legacy.status, "COMPLETED");
    assert.equal(file.legacy.retained.length, 2);
    assert.equal(file.legacy.budgetAfter - file.legacy.budgetBefore, 1);
  }
}
const impactArtifact = await read("model-impact");
assert.equal(impactArtifact.source, matrix.source);
const impact = impactArtifact.data;
assert.ok(impact.missing.agents.some(({ source }: { source: string }) => source === "AGENT_VERSION"));
assert.ok(impact.missing.agents.some(({ source }: { source: string }) => source === "WORKER_INHERITED"));
assert.ok(impact.missing.plans.length >= 2);
assert.equal(impact.stale.catalogState, "STALE");
assert.equal(impact.invalidCatalogIsUnknown, true);
const usageArtifact = await read("family-usage-metrics");
assert.equal(usageArtifact.source, matrix.source);
const usage = usageArtifact.data;
assert.deepEqual(usageArtifact.fixtureMatrix, matrix.rows.map((row: { family: string; usage: object }) => ({ family: row.family, ...row.usage })));
for (const [index, delta] of [2, 1, 1].entries()) {
  const { before, after } = usageArtifact.fixtureMatrix[index];
  assert.equal(after.reserved - before.reserved, delta);
  assert.equal(after.observedResponses - before.observedResponses, delta);
  assert.equal(after.recoveries - before.recoveries, 1);
}
for (const [index, reserved] of [[3, 4], [4, 5]] as const) {
  const { after } = usageArtifact.fixtureMatrix[index];
  assert.equal(after.reserved, reserved);
  assert.equal(after.observedResponses, reserved - 1);
  assert.equal(after.recoveries, 1);
  assert.equal(after.actualAttempts, null);
}
assert.equal(usage.families.length, 5);
assert.equal(usage.families.find(({ family }: { family: string }) => family === "ORCHESTRATION").reserved, 5);
assert.equal(usage.families.find(({ family }: { family: string }) => family === "ORCHESTRATION").recoveries, 1);
assert.ok(usage.turnGroups.some(({ provider, provenance }: { provider: string; provenance: string }) => provider === "openai" && provenance === "EFFECTIVE"));
const final = await read("final-regression");
assert.equal(final.source, "LOCAL_COMMANDS");
assert.equal(final.newRealPrompts, 0);
assert.equal(final.previousArtifacts, 64);
for (const command of ["docker", "db:check:test", "db:generate", "db:migrate", "db:migrate:test", "typecheck", "lint", "test",
  "test:integration", "build", "test:http", "test:e2e", "git diff --check", ...["06", "06-1", "06-2", "06-3", "07", "07-1", "07-2", "08"].map((phase) => `verify-${phase}`)])
  assert.equal(final.commands.find((item: { command: string }) => item.command === command)?.exitCode, 0, command);
const audit = final.commands.find((item: { command: string }) => item.command === "audit");
assert.ok(audit && (audit.exitCode === 0 || audit.counts.includes("3 high severity vulnerabilities")), "Auditoría sin resultado reproducible");
console.log("Seis artefactos verificados sin IA: cinco familias, impacto de modelos, uso y regresión.");
