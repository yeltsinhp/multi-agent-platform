import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { assertDelegationGraph, denyTools, digest } from "@multi-agent-platform/core/specialist-compiler";

const directory = resolve(import.meta.dirname, "../../artifacts");
const load = async (name: string) => JSON.parse(await readFile(resolve(directory, `phase-05-${name}.json`), "utf8"));
const [materialization, versioning, skills, graph, runtime, security, manifest, budget] = await Promise.all([
  "agent-materialization", "agent-versioning", "skill-assignments", "delegation-graph",
  "opencode-validation", "security-validation", "team-manifest", "prompt-budget",
].map(load));

assert.equal(materialization.status, "VERIFIED_TEST_RESTORATION");
assert.equal(materialization.cases.length, 2);
for (const entry of materialization.cases) {
  assert.equal(entry.objects.length, 2);
  for (const definition of entry.objects) {
    assert.equal(definition.status, "DRAFT");
    assert(definition.provenance.evidence.length > 0);
    assert.equal(definition.versions[0].digest, digest(definition.versions[0].content));
  }
}
assert(versioning.historicalUpdateRejected);
assert(versioning.versions.some((version: { id: string; published: boolean }) => version.id === versioning.pinned.versionId && version.published));
assert.equal(skills.links.length, 2);
assert.equal(skills.imported.status, "DRAFT");
assert(graph.cycleRejected && graph.escalationRejected);
assertDelegationGraph(graph.declared);
assert(security.memberWriteRejected && security.tenantRejected && security.massAssignmentRejected);
assert.equal(digest(manifest.document), manifest.digest);
assert.equal(digest(manifest.document.compiled.files), manifest.document.compiled.digest);
assert.deepEqual(manifest.document.compiled.effective, denyTools);
assert.equal(runtime.status, "VERIFIED");
assert(runtime.skill.activationObserved && runtime.skill.messageId && runtime.skill.responseMatches);
assert(runtime.delegation.toolObserved && runtime.delegation.syntheticCompletedObserved);
assert.equal(runtime.delegation.children.length, 1);
assert.equal(runtime.delegation.children[0].parentID, runtime.delegation.parentSessionId);
assert.equal(new Set([runtime.sessionId, runtime.delegation.parentSessionId, runtime.delegation.children[0].sessionID]).size, 3);
assert.equal(budget.ownPrompts, 2);
assert.equal(budget.observedDelegations, 1);
assert.equal(budget.stoppedBy, null);
console.log("Ocho artefactos verificados: procedencia, versiones, permisos, skill, delegación y presupuesto.");
