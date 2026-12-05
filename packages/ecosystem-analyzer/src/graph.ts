export const graphLimits = { nodes: 200, edges: 1000, depth: 16, paths: 100 } as const;

export interface Edge {
  id: string;
  consumerId: string;
  providerId: string;
}

export type RelationScope = "CONFIRMED" | "EXPANDED";

export function inScope(edge: { review: string; outdated: boolean }, scope: RelationScope) {
  return !edge.outdated && edge.review !== "REJECTED"
    && (scope === "EXPANDED" || edge.review === "CONFIRMED");
}

export function analyzeGraph(nodes: readonly string[], edges: readonly Edge[]) {
  if (nodes.length > graphLimits.nodes || edges.length > graphLimits.edges) throw new Error("GRAPH_LIMIT");
  const providers = new Map(nodes.map((id) => [id, new Set<string>()]));
  const consumers = new Map(nodes.map((id) => [id, new Set<string>()]));
  if (providers.size !== nodes.length) throw new Error("DUPLICATE_NODE");
  for (const { consumerId, providerId } of edges) {
    if (!providers.has(consumerId) || !providers.has(providerId)) throw new Error("UNKNOWN_NODE");
    providers.get(consumerId)!.add(providerId);
    consumers.get(providerId)!.add(consumerId);
  }

  // Kosaraju: finish order on A → B, components on its transpose.
  const seen = new Set<string>();
  const finish: string[] = [];
  function visit(id: string) {
    if (seen.has(id)) return;
    seen.add(id);
    for (const next of providers.get(id)!) visit(next);
    finish.push(id);
  }
  nodes.forEach(visit);
  function components(order: readonly string[], neighbors: (id: string) => Iterable<string>) {
    const visited = new Set<string>();
    return order.flatMap((id) => {
      if (visited.has(id)) return [];
      const component = [id];
      visited.add(id);
      for (const current of component) {
        for (const neighbor of neighbors(current)) {
          if (visited.has(neighbor)) continue;
          visited.add(neighbor);
          component.push(neighbor);
        }
      }
      return [component];
    });
  }
  const cycles = components([...finish].reverse(), (id) => consumers.get(id)!)
    .filter((component) => component.length > 1 || providers.get(component[0]!)!.has(component[0]!));
  const connected = components(nodes, (id) => [...consumers.get(id)!, ...providers.get(id)!]);
  const isolated = nodes.filter((id) => !consumers.get(id)!.size && !providers.get(id)!.size);

  function walk(origin: string, direction: "CONSUMERS" | "PROVIDERS") {
    const neighbors = direction === "CONSUMERS" ? consumers : providers;
    if (!neighbors.has(origin)) throw new Error("UNKNOWN_NODE");
    const distances = new Map([[origin, 0]]);
    const representative = new Map<string, string[]>([[origin, [origin]]]);
    const queue = [origin];
    let truncated = false;
    for (const id of queue) {
      for (const next of neighbors.get(id)!) {
        if (distances.has(next)) continue;
        const distance = distances.get(id)! + 1;
        if (distance > graphLimits.depth) { truncated = true; continue; }
        distances.set(next, distance);
        representative.set(next, [...representative.get(id)!, next]);
        queue.push(next);
      }
    }
    // Enumerate bounded simple paths; shortest distances above are independent of path budget.
    const paths: string[][] = [];
    const branch = new Set([origin]);
    function collect(id: string, path: string[]) {
      for (const next of neighbors.get(id)!) {
        if (branch.has(next)) continue;
        if (paths.length >= graphLimits.paths || path.length > graphLimits.depth) {
          truncated = true;
          break;
        }
        const extended = [...path, next];
        paths.push(extended);
        branch.add(next);
        collect(next, extended);
        branch.delete(next);
      }
    }
    collect(origin, [origin]);
    const affected = queue.slice(1).map((id) => ({ id, distance: distances.get(id)!, path: representative.get(id)! }));
    return {
      origin, direct: affected.filter(({ distance }) => distance === 1),
      transitive: affected.filter(({ distance }) => distance > 1),
      unrelated: nodes.filter((id) => !distances.has(id)),
      cycles: cycles.filter((cycle) => cycle.some((id) => distances.has(id))),
      paths, truncated,
    };
  }

  return { cycles, connected, isolated, topological: cycles.length ? null : [...finish].reverse(), walk };
}
