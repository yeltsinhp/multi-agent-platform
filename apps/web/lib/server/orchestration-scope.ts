import type { Prisma } from "@multi-agent-platform/database";
import { z } from "zod";
import { analyzeGraph } from "@multi-agent-platform/ecosystem-analyzer";

const reportOutput = z.object({ outputGraphVersion: z.number(), confirmedImpact: z.array(z.object({
  origin: z.string(), paths: z.array(z.array(z.string())),
})) });

export async function resolveOrchestrationScope(tx: Prisma.TransactionClient, workspaceId: string,
  ecosystemId: string, target: string, authorized: readonly string[], intent: string) {
  const ecosystem = await tx.ecosystem.findFirst({ where: { workspaceId, id: ecosystemId, status: "ACTIVE" } });
  if (!ecosystem) return null;
  const nodes = await tx.ecosystemNode.findMany({ where: { workspaceId, ecosystemId, removedAt: null,
    OR: [{ project: { status: "ACTIVE" } }, { external: { archivedAt: null, id: { not: "" } } }] },
    orderBy: { id: "asc" }, select: { id: true, projectId: true, externalId: true } });
  const origin = nodes.find(({ projectId }) => projectId === target);
  if (!origin) return null;
  const ids = nodes.map(({ id }) => id);
  const edges = await tx.ecosystemDependency.findMany({ where: { workspaceId, ecosystemId,
    consumerId: { in: ids }, providerId: { in: ids }, review: { not: "REJECTED" } }, orderBy: { id: "asc" } });
  const valid = edges.filter(({ review, outdatedAt }) => review === "CONFIRMED" && !outdatedAt);
  const expand = /impact|compatib|cambio|contrat|consumidor|proveedor/iu.test(intent);
  const direction = /proveedor|dependencias de|upstream/iu.test(intent) && !/impacto|consumidores/iu.test(intent)
    ? "PROVIDERS" : "CONSUMERS";
  const walk = analyzeGraph(ids, valid).walk(origin.id, direction);
  const report = await tx.ecosystemAnalysis.findFirst({ where: { workspaceId, ecosystemId, kind: "IMPACT",
    status: { in: ["COMPLETED", "PARTIAL"] } }, orderBy: { createdAt: "desc" }, select: { id: true, result: true } });
  const outcome = reportOutput.safeParse(report?.result);
  const impact = outcome.success && outcome.data.outputGraphVersion === ecosystem.graphVersion
    ? outcome.data.confirmedImpact.find((item) => item.origin === origin.id) : undefined;
  const candidates = nodes.map((node) => {
    const hit = [...walk.direct, ...walk.transitive].find(({ id }) => id === node.id);
    const path = expand ? hit?.path ?? [] : [];
    const relations = path.slice(1).map((id, index) => valid.find((edge) => direction === "CONSUMERS"
      ? edge.providerId === path[index] && edge.consumerId === id
      : edge.consumerId === path[index] && edge.providerId === id)!).map((edge) => ({
      id: edge.id, review: edge.review, contract: edge.contract, evidence: edge.evidence,
    }));
    const pending = expand && edges.some((edge) => !valid.includes(edge) && [edge.consumerId, edge.providerId].includes(node.id)
      && [edge.consumerId, edge.providerId].some((id) => id === origin.id || [...walk.direct, ...walk.transitive].some((item) => item.id === id)));
    const classification = node.id === origin.id ? "TARGET" : path.length ? "CONTRACT_REVIEW" : pending ? "UNKNOWN_IMPACT" : "NO_IDENTIFIED_IMPACT";
    return { ...node, classification, path, relations, authorized: node.projectId !== null && authorized.includes(node.projectId),
      reason: node.id === origin.id ? "Objetivo explícito." : path.length ? "Camino confirmado y vigente."
        : pending ? "Relación pendiente u obsoleta; requiere verificación." : "Sin camino aplicable confirmado para la solicitud.",
      impactReportId: impact && impact.paths.some((item) => item.join("/") === path.join("/")) ? report!.id : null };
  });
  return { ecosystemId, graphVersion: ecosystem.graphVersion, origin: target, direction, candidates,
    uncertainty: impact ? null : "No hay un informe de impacto vigente aplicable al objetivo.", cycles: walk.cycles };
}
