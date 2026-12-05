import type { Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";

export const evidencePin = z.object({ id: z.string(), digest: z.string() });
const projection = z.object({ integrations: z.array(z.object({ file: z.string(), observations: z.array(z.json()) })).optional() });
const graph = z.object({
  reports: z.array(z.object({ nodeId: z.string(), analysisId: z.string(), projectId: z.string() })),
  edges: z.array(z.object({ id: z.string(), consumerId: z.string(), providerId: z.string(), review: z.string(),
    outdated: z.boolean(), evidence: z.array(z.object({ id: z.string(), digest: z.string() })) })),
});
const outcome = z.object({ outputGraphVersion: z.number().int(),
  confirmedImpact: z.array(z.object({ paths: z.array(z.array(z.string())) })) });
type Scope = { workspaceId: string; taskId: string };

export async function authorizeCollaborationEvidence(tx: Prisma.TransactionClient, scope: Scope,
  pin: z.infer<typeof evidencePin>, participant: { id: string; projectId: string }, machineId: string, lock: boolean,
) {
  const row = await tx.projectAnalysisEvidence.findFirst({ where: { id: pin.id, digest: pin.digest,
    analysis: { workspaceId: scope.workspaceId } }, include: { analysis: { include: { location: true } } } });
  if (!row) throw new Error("INSUFFICIENT_EVIDENCE");
  const { analysis } = row;
  const source = analysis.projectId;
  if (lock) {
    await tx.$queryRaw`SELECT id FROM "project" WHERE id = ${source} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "projectLocation" WHERE id = ${analysis.locationId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "projectAccessGrant" WHERE id = ${analysis.accessGrantId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "projectAnalysis" WHERE id = ${analysis.id} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "projectAnalysisEvidence" WHERE id = ${row.id} FOR SHARE`;
    if (source !== participant.projectId) await tx.$queryRaw`SELECT "evidenceId" FROM "collaborationEvidenceShare"
      WHERE "workspaceId" = ${scope.workspaceId} AND "taskId" = ${scope.taskId}
      AND "participantId" = ${participant.id} AND "evidenceId" = ${row.id} FOR SHARE`;
    return authorizeCollaborationEvidence(tx, scope, pin, participant, machineId, false);
  }
  if (analysis.location.machineId !== machineId || analysis.location.status !== "VERIFIED" || !analysis.location.canonicalPath)
    throw new Error("ACCESS_REVOKED");
  const grant = await tx.projectAccessGrant.count({ where: { id: analysis.accessGrantId, workspaceId: scope.workspaceId,
    projectId: source, locationId: analysis.locationId, status: "ACTIVE", allowAiProcessing: true,
    scopes: { has: "TRANSMIT_SANITIZED_EVIDENCE" }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
  const latest = await tx.projectAnalysis.findFirst({ where: { workspaceId: scope.workspaceId, projectId: source,
    project: { status: "ACTIVE", analysisStatus: { not: "OUTDATED" } }, status: { in: ["COMPLETED", "PARTIAL"] } },
  orderBy: { version: "desc" }, select: { id: true } });
  if (!grant || latest?.id !== analysis.id || !await tx.collaborationProject.count({ where: { ...scope, projectId: source } }))
    throw new Error("ACCESS_REVOKED");
  if (source !== participant.projectId && !await tx.collaborationEvidenceShare.count({ where: { ...scope,
    participantId: participant.id, evidenceId: row.id, sourceProjectId: source, digest: row.digest, revokedAt: null } }))
    throw new Error("EVIDENCE_SHARE_REQUIRED");
  return row;
}

export async function readCollaborationEvidence(tx: Prisma.TransactionClient, scope: Scope,
  pin: z.infer<typeof evidencePin>, participant: { id: string; projectId: string }, machineId: string, lock: boolean,
  assertFixture: (path: string) => unknown) {
  const row = await authorizeCollaborationEvidence(tx, scope, pin, participant, machineId, lock);
  const { analysis } = row;
  assertFixture(analysis.location.canonicalPath!);
  const sources = projection.safeParse(analysis.report).data?.integrations;
  const observations = sources?.find(({ file }) => file === row.relativePath)?.observations;
  // Los extractos sintéticos existentes llevan un digest del contenido. Las demás
  // evidencias del analizador conservan su digest original y su resumen sanitizado.
  const content = row.kind === "SYNTHETIC_CONTRACT"
    ? (observations && digest(observations) === row.digest ? observations : null)
    : row.summary;
  if (!content?.length || JSON.stringify(content).length > 1800) throw new Error("INSUFFICIENT_EVIDENCE");
  return { id: row.id, digest: row.digest, projectId: analysis.projectId, analysisId: analysis.id, observations: content };
}

export async function readEcosystemContext(tx: Prisma.TransactionClient, scope: Scope, ecosystemId: string,
  pin: z.infer<typeof evidencePin>, authorized: readonly { id: string; digest: string; projectId: string; analysisId: string }[], lock: boolean) {
  if (lock) {
    await tx.$queryRaw`SELECT id FROM "ecosystem" WHERE id = ${ecosystemId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "ecosystemAnalysis" WHERE id = ${pin.id} FOR SHARE`;
  }
  const report = await tx.ecosystemAnalysis.findFirst({ where: { id: pin.id, workspaceId: scope.workspaceId,
    ecosystemId, status: { in: ["COMPLETED", "PARTIAL"] }, ecosystem: { status: "ACTIVE" } }, include: { ecosystem: true } });
  if (!report || digest([report.snapshot, report.result]) !== pin.digest) throw new Error("ECOSYSTEM_EVIDENCE_CHANGED");
  const snapshot = graph.safeParse(report.snapshot);
  const result = outcome.safeParse(report.result);
  if (!snapshot.success || !result.success || report.ecosystem.graphVersion !== result.data.outputGraphVersion)
    throw new Error("ECOSYSTEM_EVIDENCE_CHANGED");
  const nodes = new Map(snapshot.data.reports.filter((item) =>
    authorized.some(({ projectId, analysisId }) => projectId === item.projectId && analysisId === item.analysisId))
    .map(({ nodeId, projectId }) => [nodeId, projectId]));
  const edges = snapshot.data.edges.filter((edge) => edge.review === "CONFIRMED" && !edge.outdated
    && nodes.has(edge.consumerId) && nodes.has(edge.providerId) && edge.evidence.length > 0
    && edge.evidence.every((ref) => authorized.some(({ id, digest }) => id === ref.id && digest === ref.digest)));
  const connections = new Set(edges.map(({ consumerId, providerId }) => `${providerId}:${consumerId}`));
  const paths = result.data.confirmedImpact.flatMap(({ paths }) => paths).filter((path) => path.length > 1
    && path.slice(1).every((node, index) => connections.has(`${path[index]}:${node}`))).map((path) => path.map((node) => nodes.get(node)!));
  const observations = { relations: edges.map(({ id, consumerId, providerId }) =>
    ({ id, consumerProjectId: nodes.get(consumerId)!, providerProjectId: nodes.get(providerId)! })), confirmedImpact: paths,
  limitation: "Proyección de relaciones confirmadas y caminos autorizados; no representa todo el ecosistema ni ejecución." };
  if (!edges.length || JSON.stringify(observations).length > 1800) throw new Error("INSUFFICIENT_EVIDENCE");
  return { ...pin, version: result.data.outputGraphVersion, observations };
}
