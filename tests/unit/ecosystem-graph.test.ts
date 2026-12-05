import { describe, expect, it } from "vitest";
import { analyzeGraph, inScope, graphLimits } from "@multi-agent-platform/ecosystem-analyzer";
import { analysisRequest, contract, relationCandidates, type Snapshot } from "@multi-agent-platform/ecosystem-analyzer/contracts";

const edge = (consumerId: string, providerId: string) => ({ id: `${consumerId}-${providerId}`, consumerId, providerId });

describe("grafo universal e impacto potencial", () => {
  it("admite un grafo vacío y proyectos solos", () => {
    expect(analyzeGraph([], [])).toMatchObject({ cycles: [], isolated: [], connected: [], topological: [] });
    expect(analyzeGraph(["solo"], []).walk("solo", "CONSUMERS")).toMatchObject({ direct: [], transitive: [], unrelated: [] });
  });

  it("invierte el recorrido de impacto sin invertir las aristas y conserva caminos alternativos", () => {
    const graph = analyzeGraph(["a", "b", "c", "d", "externo", "independiente"], [
      edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "d"), edge("d", "externo"),
    ]);
    expect(graph.walk("externo", "CONSUMERS")).toMatchObject({
      direct: [{ id: "d", distance: 1 }],
      transitive: [{ id: "b", distance: 2 }, { id: "c", distance: 2 }, { id: "a", distance: 3 }],
      unrelated: ["independiente"],
    });
    expect(graph.walk("d", "CONSUMERS").paths).toEqual(expect.arrayContaining([["d", "b", "a"], ["d", "c", "a"]]));
    expect(graph.walk("a", "PROVIDERS").direct.map(({ id }) => id)).toEqual(["b", "c"]);
    expect(graph.walk("a", "CONSUMERS").direct).toEqual([]);
    expect(graph.connected).toHaveLength(2);
    expect(graph.topological!.indexOf("a")).toBeLessThan(graph.topological!.indexOf("externo"));
  });

  it("detecta ciclos y autodependencias sin recorrer indefinidamente", () => {
    const graph = analyzeGraph(["a", "b", "c", "d"], [edge("a", "b"), edge("b", "a"), edge("b", "c"), edge("d", "d")]);
    expect(graph.cycles.map((part) => part.sort())).toEqual(expect.arrayContaining([["a", "b"], ["d"]]));
    expect(graph.topological).toBeNull();
    expect(graph.walk("a", "CONSUMERS").direct).toEqual([{ id: "b", distance: 1, path: ["a", "b"] }]);
  });

  it("aplica límites de nodos, profundidad y caminos; rechaza aristas huérfanas", () => {
    const nodes = Array.from({ length: graphLimits.depth + 3 }, (_, index) => String(index));
    const chain = nodes.slice(1).map((id, index) => edge(id, nodes[index]!));
    const result = analyzeGraph(nodes, chain).walk("0", "CONSUMERS");
    expect(result.truncated).toBe(true);
    expect(result.transitive.at(-1)?.distance).toBe(graphLimits.depth);
    const dense = nodes.slice(0, 11).flatMap((id, index) => nodes.slice(0, index).map((other) => edge(id, other)));
    const alternatives = analyzeGraph(nodes, dense).walk("0", "CONSUMERS");
    expect(alternatives.paths).toHaveLength(graphLimits.paths);
    expect(alternatives.truncated).toBe(true);
    expect(() => analyzeGraph(["a"], [edge("a", "missing")])).toThrow("UNKNOWN_NODE");
    expect(() => analyzeGraph(Array.from({ length: graphLimits.nodes + 1 }, (_, i) => String(i)), [])).toThrow("GRAPH_LIMIT");
  });

  it("separa confirmación humana, candidatos, relaciones rechazadas y obsoletas", () => {
    expect(inScope({ review: "PENDING", outdated: false }, "CONFIRMED")).toBe(false);
    expect(inScope({ review: "PENDING", outdated: false }, "EXPANDED")).toBe(true);
    expect(inScope({ review: "REJECTED", outdated: false }, "EXPANDED")).toBe(false);
    expect(inScope({ review: "CONFIRMED", outdated: true }, "EXPANDED")).toBe(false);
    expect(inScope({ review: "CONFIRMED", outdated: false }, "CONFIRMED")).toBe(true);
  });

  it("exige consentimiento de IA, objetivos únicos y contratos sin estados de runtime", () => {
    expect(analysisRequest.safeParse({ kind: "GRAPH", mode: "INTELLIGENT" }).success).toBe(false);
    expect(analysisRequest.safeParse({ kind: "IMPACT", mode: "LOCAL_INVENTORY", targets: ["a", "a"] }).success).toBe(false);
    expect(contract.safeParse({ protocol: "HTTP REST", operation: "GET", path: "/books", tested: true }).success).toBe(false);
    expect(relationCandidates({ nodes: [], edges: [], reports: [] } satisfies Snapshot)).toEqual([]);
  });
});
