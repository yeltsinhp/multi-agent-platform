import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (name: string) => JSON.parse(await readFile(`artifacts/phase-08-${name}.json`, "utf8"));
const capabilities = await read("engine-capabilities");
const diagnostic = await read("provider-diagnostics");
assert.equal(diagnostic.source, "LOCAL_OPENCODE_WITHOUT_INFERENCE");
assert.equal(diagnostic.ownPrompts, 0);
assert.equal(diagnostic.version, capabilities.engineVersion);
assert.equal(diagnostic.catalog, "OBSERVED");
assert.equal(diagnostic.authentication, "UNKNOWN");
assert.ok(diagnostic.providers.some(({ id }: { id: string }) => id === diagnostic.resolved?.providerID));
assert.ok(diagnostic.models.some((model: { id: string; providerID: string; enabled: boolean; deprecated: boolean }) =>
  model.id === diagnostic.resolved?.id && model.providerID === diagnostic.resolved?.providerID && model.enabled && !model.deprecated));
const profiles = (await read("connection-profiles")).data;
assert.equal(profiles.before, "ChatGPT Plus");
assert.equal(profiles.after.name, "ChatGPT Pro");
assert.equal(profiles.after.selected, true);
assert.equal(profiles.archived, true);
assert.equal(profiles.account.identity, "UNKNOWN");
assert.equal(profiles.account.subscription, "UNKNOWN");
assert.equal(profiles.account.quota, null);
const catalog = (await read("model-catalog")).data;
assert.equal(catalog.machines[0].stale, true);
assert.equal(catalog.machines[0].observation.catalog, "OBSERVED");
const errors = (await read("provider-error-handling")).data;
assert.deepEqual(errors.events.map(({ kind }: { kind: string }) => kind), ["PAUSED", "RECOVERY_AUTHORIZED"]);
assert.equal(errors.events[0].code, "OPENCODE_RATE_LIMIT");
assert.ok(Date.parse(errors.events[0].retryNotBefore) > Date.parse(errors.events[0].createdAt));
assert.equal(errors.rejectedEarly, true);
assert.equal(errors.rejectedWithoutDiagnostic, true);
const recovery = (await read("pause-recovery")).data;
assert.deepEqual(recovery.claimsWhilePaused, [null, null]);
assert.equal(recovery.before.length, 2);
assert.equal(recovery.after.length, 3);
assert.ok(recovery.before.every((item: { result: string; review: string }) => recovery.after.some(
  ({ result, review }: { result: string; review: string }) => result === item.result && review === item.review)));
assert.equal(recovery.beforeBudget, 4);
assert.equal(recovery.afterBudget, 6);
const usage = (await read("usage-observability")).data;
assert.equal(usage.metrics.budgetReserved, usage.observedByMock);
assert.equal(usage.metrics.globalCapacity, 2);
assert.equal(usage.metrics.slotsInWorkspace, 0);
const security = (await read("security-validation")).data;
for (const key of ["memberMutationRejected", "crossWorkspaceRejected", "secretInputRejected", "secretProjectionExcluded", "globalCommandRejected"])
  assert.equal(security[key], true);
const final = await read("final-regression");
assert.equal(final.newRealPrompts, 0);
assert.equal(final.historicalArtifacts, 55);
for (const command of ["docker", "db:check:test", "db:generate", "db:migrate", "db:migrate:test", "typecheck",
  "lint", "test", "test:integration", "build", "test:http", "test:e2e", "git diff --check"]) {
  const run = final.commands.find((entry: { command: string }) => entry.command === command);
  assert.ok(run && Number.isInteger(run.exitCode) && run.elapsedMs >= 0, command);
}
const failures = final.commands.filter(({ exitCode, command }: { exitCode: number; command: string }) => exitCode !== 0 && command !== "audit");
console.log(`Nueve artefactos verificados sin inferencia; ${failures.length} comprobaciones de regresión con salida no cero.`);
if (failures.length) {
  console.log(failures.map(({ command }: { command: string }) => command).join(", "));
  process.exitCode = 1;
}
