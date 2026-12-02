export interface ProjectNode {
  id: string;
  dependsOn: readonly string[];
  external?: boolean;
}

export interface ImpactResult {
  origin: string;
  inspect: string[];
  modify: string[];
}

export function analyzeImpact(
  projects: readonly ProjectNode[],
  origin: string,
  modify: readonly string[] = [],
): ImpactResult {
  const byId = new Map(projects.map((project) => [project.id, project]));
  if (!byId.has(origin)) throw new Error(`Proyecto desconocido: ${origin}`);
  const visited = new Set<string>();
  const queue = [origin];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);
    for (const dependency of byId.get(current)?.dependsOn ?? []) queue.push(dependency);
  }
  return {
    origin,
    inspect: [...visited],
    modify: modify.filter((id) => visited.has(id) && !byId.get(id)?.external),
  };
}
