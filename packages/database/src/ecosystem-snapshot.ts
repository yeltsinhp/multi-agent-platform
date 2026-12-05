import { createHash } from "node:crypto";
import { evidence, graphSnapshot, integrationObservations } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import { graphLimits } from "@multi-agent-platform/ecosystem-analyzer";
import { z } from "zod";
import type { Prisma } from "./generated/prisma/client.ts";

const reportData = z.object({
  detectedClassification: z.json().optional(),
  technologies: z.json().optional(),
  structure: z.json().optional(),
  integrations: z.array(z.object({ file: z.string(), observations: integrationObservations })).max(2).optional(),
});

export function inputDigest(input: unknown) {
  return createHash("sha256").update(JSON.stringify(input, (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  })).digest("hex");
}

export async function ecosystemSnapshot(db: Prisma.TransactionClient, workspaceId: string, ecosystemId: string) {
  const nodes = await db.ecosystemNode.findMany({
    where: { workspaceId, ecosystemId, removedAt: null }, orderBy: { id: "asc" }, take: graphLimits.nodes + 1,
    include: {
      project: { select: { name: true, status: true, analysisStatus: true } },
      external: { select: { name: true, archivedAt: true, sanitizedEndpoint: true } },
    },
  });
  if (nodes.length > graphLimits.nodes) throw new Error("GRAPH_LIMIT");
  const projectIds = nodes.filter((node) => node.project?.status === "ACTIVE" && node.project.analysisStatus !== "OUTDATED")
    .map((node) => node.projectId!);
  const analyses = await db.projectAnalysis.findMany({
    where: { workspaceId, projectId: { in: projectIds }, status: { in: ["COMPLETED", "PARTIAL"] },
      location: { workspaceId } },
    orderBy: [{ projectId: "asc" }, { version: "desc" }], distinct: ["projectId"],
    select: {
      id: true, version: true, projectId: true, inventoryFingerprint: true, report: true,
      accessGrant: { select: { status: true, expiresAt: true, workspaceId: true, projectId: true,
        locationId: true, allowAiProcessing: true, scopes: true } },
      locationId: true,
      evidences: { orderBy: { id: "asc" }, take: 80 },
      findings: { where: { verificationStatus: "APPROVED" }, orderBy: { id: "asc" }, take: 30 },
      agentRecommendations: { select: { identifier: true }, orderBy: { identifier: "asc" } },
      skillRecommendations: { select: { identifier: true }, orderBy: { identifier: "asc" } },
    },
  });
  const reports = analyses.flatMap((analysis) => {
    const parsed = reportData.safeParse(analysis.report);
    if (!parsed.success || analysis.inventoryFingerprint === null) return [];
    const data = parsed.data;
    const node = nodes.find(({ projectId }) => projectId === analysis.projectId)!;
    const observations = data.integrations ?? [];
    const refs = analysis.evidences.map((item) => ({
      id: item.id, projectId: analysis.projectId, reportId: analysis.id, file: item.relativePath,
      kind: item.kind, digest: item.digest, observation: item.summary.slice(0, 800),
      scope: "STATIC" as const, limitation: "Evidencia de archivo; no demuestra tráfico ni disponibilidad.",
    }));
    const byFile = new Map(refs.map((item) => [item.file, item.id]));
    const evidenceIds = new Set(refs.map(({ id }) => id));
    const integrations = observations.flatMap(({ file, observations }) => {
      const evidenceId = byFile.get(file);
      return evidenceId ? observations.map((observation) => ({ observation, evidenceId })) : [];
    });
    const eligibleForAi = analysis.accessGrant.status === "ACTIVE"
      && analysis.accessGrant.workspaceId === workspaceId && analysis.accessGrant.projectId === analysis.projectId
      && analysis.accessGrant.locationId === analysis.locationId && analysis.accessGrant.allowAiProcessing
      && analysis.accessGrant.scopes.includes("TRANSMIT_SANITIZED_EVIDENCE")
      && (analysis.accessGrant.expiresAt === null || analysis.accessGrant.expiresAt > new Date());
    return [{
      nodeId: node.id, projectId: analysis.projectId, analysisId: analysis.id, version: analysis.version,
      fingerprint: analysis.inventoryFingerprint, eligibleForAi,
      classification: data.detectedClassification ?? null, technologies: data.technologies ?? null,
      modules: data.structure ?? null,
      findings: analysis.findings.map(({ title, summary, evidenceIds: referenced }) => ({
        title, summary, evidenceIds: referenced.map((id) => evidenceIds.has(id) ? id
          : evidenceIds.has(`${analysis.id}-${id}`) ? `${analysis.id}-${id}` : byFile.get(id))
          .filter((id): id is string => id !== undefined),
      })),
      agents: analysis.agentRecommendations.map(({ identifier }) => identifier),
      skills: analysis.skillRecommendations.map(({ identifier }) => identifier),
      integrations, evidence: refs,
    }];
  });
  const currentReports = new Set(reports.map(({ analysisId }) => analysisId));
  const ids = nodes.map(({ id }) => id);
  const edges = await db.ecosystemDependency.findMany({
    where: { workspaceId, ecosystemId, consumerId: { in: ids }, providerId: { in: ids } },
    orderBy: { id: "asc" }, take: graphLimits.edges + 1,
  });
  const snapshotNodes = nodes.map((node) => ({
    id: node.id, kind: node.kind, projectId: node.projectId,
    name: node.project?.name ?? node.external!.name,
    archived: node.project?.status === "ARCHIVED" || node.external?.archivedAt != null,
    service: node.external?.sanitizedEndpoint ? new URL(node.external.sanitizedEndpoint).hostname : null,
  }));
  const archived = new Set(snapshotNodes.filter((node) => node.archived).map((node) => node.id));
  return graphSnapshot.parse({
    nodes: snapshotNodes, reports,
    edges: edges.map((edge) => {
      const refs = z.array(evidence).parse(edge.evidence);
      return {
        id: edge.id, consumerId: edge.consumerId, providerId: edge.providerId, type: edge.type, scope: edge.scope,
        description: edge.description, source: edge.source, review: edge.review, contract: edge.contract,
        confidence: edge.confidence, evidence: refs,
        outdated: edge.outdatedAt !== null || archived.has(edge.consumerId) || archived.has(edge.providerId)
          || refs.some(({ reportId }) => !currentReports.has(reportId)),
      };
    }),
  });
}
