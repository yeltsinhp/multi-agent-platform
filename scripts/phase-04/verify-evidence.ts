import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { analyzeGraph, inScope } from "@multi-agent-platform/ecosystem-analyzer";
import { graphSnapshot } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import { z } from "zod";

const directory = resolve(import.meta.dirname, "../../artifacts");
const artifact = (name: string) => resolve(directory, `phase-04-${name}.json`);
const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(artifact(name), "utf8"));
const events = z.array(z.object({
  sessionId: z.string().optional(), role: z.string().optional(), type: z.string(),
  effectiveModel: z.object({ id: z.string(), providerID: z.string() }).optional(), observedRetries: z.number().nullable().optional(),
}));
const ecosystem = z.object({
  status: z.literal("COMPLETED"), snapshot: graphSnapshot, analysisId: z.string(), events,
  persistedRelations: graphSnapshot.shape.edges,
  result: z.object({ intelligence: z.object({ verifier: z.object({ verdicts: z.array(z.object({ verdict: z.string() })) }) }) }),
});

const [a, b] = await Promise.all(["a", "b"].map(async (key) => ecosystem.parse(await read(`ecosystem-${key}-evidence`))));
assert(a && b);
const summaries = [];
const sessions = new Set<string>();
for (const [report, expected] of [[a, 3], [b, 5]] as const) {
  const { snapshot, persistedRelations, events, result } = report;
  assert.equal(snapshot.nodes.length, 5);
  assert.equal(persistedRelations.length, expected);
  assert.equal(result.intelligence.verifier.verdicts.filter(({ verdict }) => verdict === "APPROVED").length, expected);
  const evidence = new Map(snapshot.reports.flatMap((item) => item.evidence).map((ref) => [ref.id, ref]));
  for (const edge of persistedRelations) {
    assert.equal(edge.source, "DETECTED");
    assert.equal(edge.review, "PENDING");
    assert(inScope(edge, "EXPANDED") && !inScope(edge, "CONFIRMED"));
    assert(edge.evidence.length > 0);
    for (const ref of edge.evidence) {
      const original = evidence.get(ref.id);
      assert.equal(original?.reportId, ref.reportId);
      assert.equal(original?.projectId, ref.projectId);
      assert.equal(original?.digest, ref.digest);
    }
  }
  const responses = events.filter(({ type }) => type === "model.responded");
  assert.equal(responses.length, 2);
  assert.equal(new Set(responses.map(({ role }) => role)).size, 2);
  for (const { sessionId, effectiveModel, observedRetries } of responses) {
    assert(sessionId && effectiveModel);
    assert(!sessions.has(sessionId));
    sessions.add(sessionId);
    assert.equal(observedRetries, 0);
  }
  const names = new Map(snapshot.nodes.map(({ id, name }) => [id, name]));
  const graph = analyzeGraph([...names.keys()], persistedRelations);
  summaries.push({
    analysisId: report.analysisId, isolated: graph.isolated.map((id) => names.get(id)),
    relations: persistedRelations.map(({ consumerId, providerId, type, contract }) =>
      ({ consumer: names.get(consumerId), provider: names.get(providerId), type, contract })),
    components: graph.connected.map((group) => group.map((id) => names.get(id))), cycles: graph.cycles,
  });
}
assert.deepEqual(summaries[0]?.isolated, ["Planificador independiente"]);
assert.equal(b.result.intelligence.verifier.verdicts.filter(({ verdict }) => verdict === "REJECTED").length, 1);
assert(!b.persistedRelations.some(({ contract }) => contract?.operation === "legacySlice"));
const impact = z.object({
  status: z.literal("COMPLETED"), analysisId: z.string(), events, snapshot: graphSnapshot,
  result: z.object({ impact: z.array(z.object({
    origin: z.string(), direct: z.array(z.object({ id: z.string(), distance: z.number() })),
    transitive: z.array(z.object({ id: z.string(), distance: z.number() })),
  })) }),
}).parse(await read("impact-evidence"));
const name = (id: string) => impact.snapshot.nodes.find((node) => node.id === id)?.name;
const path = impact.result.impact[0];
assert(path);
assert.equal(name(path.origin), "Adaptador de inventario");
assert.deepEqual(path.direct.map(({ id, distance }) => [name(id), distance]), [["Backend catálogo", 1]]);
assert.deepEqual(path.transitive.map(({ id, distance }) => [name(id), distance]), [["Frontend catálogo", 2]]);
const impactSession = impact.events.find(({ type }) => type === "model.responded");
assert(impactSession?.sessionId && !sessions.has(impactSession.sessionId) && impactSession.effectiveModel);

const budget = z.object({ ownPrompts: z.number(), maximumOwnPrompts: z.number(), sessionsWithRetryEvidence: z.number(),
  observedRetryEvents: z.number(), stoppedBy: z.null() }).parse(await read("prompt-budget"));
assert(budget.ownPrompts <= budget.maximumOwnPrompts);
assert.equal(budget.sessionsWithRetryEvidence, budget.ownPrompts);
assert.equal(budget.observedRetryEvents, 0);

const cycle = analyzeGraph(["a", "b", "c", "solitario"], [
  { id: "ab", consumerId: "a", providerId: "b" }, { id: "ba", consumerId: "b", providerId: "a" },
  { id: "bc", consumerId: "b", providerId: "c" },
]);
assert.deepEqual(cycle.cycles, [["a", "b"]]);
assert.equal(cycle.topological, null);
const inverse = cycle.walk("c", "CONSUMERS");
assert.deepEqual(inverse.direct.map(({ id }) => id), ["b"]);
assert.deepEqual(inverse.transitive.map(({ id }) => id), ["a"]);
await writeFile(artifact("graph-validation"), `${JSON.stringify({
  status: "VERIFIED", ecosystems: summaries, impact: { analysisId: impact.analysisId, target: name(path.origin),
    direct: path.direct.map(({ id }) => name(id)), transitive: path.transitive.map(({ id }) => name(id)) },
  syntheticCycle: { cycles: cycle.cycles, isolated: cycle.isolated, impact: inverse },
  budget, source: "Validación determinista de exportaciones PostgreSQL _test y caso unitario sintético; sin generación.",
}, null, 2)}\n`);
console.log("Evidencia de A, B, verificación, impacto, ciclos y presupuesto validada.");
