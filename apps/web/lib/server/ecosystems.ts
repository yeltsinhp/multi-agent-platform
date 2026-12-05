import { getPrisma, Prisma } from "@multi-agent-platform/database";
import { ecosystemSnapshot, inputDigest } from "@multi-agent-platform/database/ecosystem-snapshot";
import { modelName, modelReference, recoveryModelAvailable } from "./provider-models.ts";
import { graphLimits } from "@multi-agent-platform/ecosystem-analyzer";
import { analysisRequest, classification, contract, identifier } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import { z } from "zod";
import { ServiceError, isPrismaUniqueError } from "./errors.ts";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";

const name = z.string().trim().min(1).max(120);
const text = z.string().trim().max(800).default("");
const ecosystemFields = z.object({
  name, slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(100),
  description: text, purpose: text,
}).strict();

export const endpoint = z.string().trim().max(300).transform((value, ctx) => {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password
      && !url.search && !url.hash && url.pathname === "/" && !value.includes("@")
      && !value.includes("?") && !value.includes("#") && !value.includes("\\")) return url.origin;
  } catch { /* el esquema rechaza el valor */ }
  ctx.addIssue({ code: "custom", message: "Use un origen HTTP(S) sin credenciales, ruta, consulta ni fragmento" });
  return z.NEVER;
});

const systemFields = z.object({ name, description: text, category: classification, endpoint: endpoint.default("") }).strict();
const relationFields = z.object({
  type: classification.transform((value) => value.toLowerCase()), description: text,
  scope: classification.optional(), contract: contract.optional(),
}).strict();
const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), data: ecosystemFields }).strict(),
  z.object({ action: z.literal("archive") }).strict(),
  z.object({ action: z.literal("associate"), projectId: identifier }).strict(),
  z.object({ action: z.literal("removeProject"), nodeId: identifier }).strict(),
  z.object({ action: z.literal("registerExternal"), data: systemFields }).strict(),
  z.object({ action: z.literal("editExternal"), nodeId: identifier, data: systemFields }).strict(),
  z.object({ action: z.literal("archiveExternal"), nodeId: identifier }).strict(),
  z.object({ action: z.literal("declare"), consumerId: identifier, providerId: identifier, data: relationFields }).strict(),
  z.object({ action: z.literal("editRelation"), relationId: identifier, data: relationFields }).strict(),
  z.object({ action: z.literal("review"), relationId: identifier, review: z.enum(["CONFIRMED", "REJECTED"]) }).strict(),
  z.object({ action: z.literal("analyze"), data: analysisRequest }).strict(),
  z.object({ action: z.literal("cancel"), analysisId: identifier }).strict(),
  z.object({ action: z.literal("resume"), analysisId: identifier }).strict(),
]);

const missing = () => new ServiceError("NOT_FOUND", "Recurso no disponible en este ecosistema", 404);
const conflict = (message: string) => new ServiceError("CONFLICT", message, 409);

async function visibleEcosystem(db: Prisma.TransactionClient, userId: string, id: string, owner = false) {
  const ecosystem = await db.ecosystem.findFirst({
    where: { id, workspace: { memberships: { some: { userId, status: "ACTIVE" } } } },
  });
  if (ecosystem === null) throw missing();
  const authorize = owner ? requireWorkspaceOwner : requireActiveMembership;
  const membership = await authorize(userId, ecosystem.workspaceId, db);
  return { ecosystem, role: membership.role };
}

export async function listEcosystems(userId: string, workspaceId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    await requireActiveMembership(userId, workspaceId, tx);
    return tx.ecosystem.findMany({
      where: { workspaceId }, orderBy: { name: "asc" },
      include: {
        nodes: { where: { removedAt: null, OR: [{ kind: "PROJECT" }, { external: { archivedAt: null } }] },
          select: { kind: true } },
        analyses: { take: 1, orderBy: { createdAt: "desc" },
          select: { status: true, kind: true, createdAt: true } },
      },
    }).then(async (items) => {
      const relations = await tx.ecosystemDependency.groupBy({
        by: ["ecosystemId"],
        where: { workspaceId, consumer: { removedAt: null }, provider: { removedAt: null } },
        _count: true,
      });
      return items.map((item) => ({ ...item, relationCount: relations.find((row) => row.ecosystemId === item.id)?._count ?? 0 }));
    });
  }, { isolationLevel: "RepeatableRead" });
}

export async function createEcosystem(userId: string, workspaceId: string, raw: unknown, db = getPrisma()) {
  const data = ecosystemFields.parse(raw);
  try {
    return await db.$transaction(async (tx) => {
      await requireWorkspaceOwner(userId, workspaceId, tx);
      return tx.ecosystem.create({ data: { ...data, workspaceId, createdById: userId } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (isPrismaUniqueError(error)) throw conflict("Ya existe un ecosistema con ese slug");
    throw error;
  }
}

export async function getEcosystem(userId: string, id: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const { ecosystem, role } = await visibleEcosystem(tx, userId, id);
    const workspaceId = ecosystem.workspaceId;
    const snapshot = await ecosystemSnapshot(tx, workspaceId, id);
    const history = await tx.ecosystemAnalysis.findMany({
      where: { workspaceId, ecosystemId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
      select: { id: true, createdAt: true, completedAt: true, status: true, kind: true, mode: true, graphVersion: true,
        snapshot: true, result: true, request: true, errorCode: true, modelRequestCount: true },
    });
    const projects = role !== "OWNER" ? [] : await tx.project.findMany({
      where: { workspaceId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" },
    });
    const systems = await tx.ecosystemNode.findMany({
      where: { workspaceId, ecosystemId: id, kind: "EXTERNAL" },
      select: { id: true, external: { select: { name: true, category: true, description: true, sanitizedEndpoint: true, archivedAt: true } } },
    });
    const revisions = await tx.ecosystemDependencyRevision.findMany({
      where: { dependency: { workspaceId, ecosystemId: id } },
      orderBy: { graphVersion: "desc" }, take: 100,
      select: { dependencyId: true, action: true, graphVersion: true, actorId: true, createdAt: true },
    });
    const freshness = inputDigest([snapshot.nodes, snapshot.reports.map(({ analysisId, fingerprint, eligibleForAi }) =>
      ({ analysisId, fingerprint, eligibleForAi }))]);
    return { ecosystem, role, snapshot, systems, revisions,
      projects: projects.filter((project) => !snapshot.nodes.some(({ projectId }) => projectId === project.id)),
      history: history.map(({ snapshot: old, ...item }) => {
        const historic = z.object({ nodes: z.array(z.json()), reports: z.array(z.object({
          analysisId: identifier, fingerprint: z.string(), eligibleForAi: z.boolean(),
        })) }).parse(old);
        const output = z.object({ outputGraphVersion: z.number() }).safeParse(item.result).data;
        return { id: item.id, status: item.status, mode: item.mode, kind: item.kind, graphVersion: item.graphVersion,
          createdAt: item.createdAt, completedAt: item.completedAt, errorCode: item.errorCode,
          outdated: (output?.outputGraphVersion ?? item.graphVersion) !== ecosystem.graphVersion
          || freshness !== inputDigest([historic.nodes, historic.reports]) };
      }),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function getEcosystemAnalysis(userId: string, id: string, analysisId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const { ecosystem } = await visibleEcosystem(tx, userId, id);
    const analysis = await tx.ecosystemAnalysis.findFirst({
      where: { id: analysisId, ecosystemId: id, workspaceId: ecosystem.workspaceId },
      omit: { leaseToken: true, workerId: true, activeSessionId: true, machineId: true, checkpoint: true },
    });
    if (analysis === null) throw missing();
    return analysis;
  }, { isolationLevel: "RepeatableRead" });
}

export async function mutateEcosystem(userId: string, id: string, raw: unknown, db = getPrisma()) {
  const command = commandSchema.parse(raw);
  try {
    return await db.$transaction(async (tx) => {
      const { ecosystem } = await visibleEcosystem(tx, userId, id, true);
      if (ecosystem.status === "ARCHIVED") throw conflict("El ecosistema está archivado");
      const tenant = { workspaceId: ecosystem.workspaceId, ecosystemId: id };
      // El mismo candado de fila serializa mutaciones, snapshots y publicación del Worker.
      await tx.$queryRaw`SELECT id FROM "ecosystem" WHERE id = ${id} FOR UPDATE`;
      const now = new Date();
      const bump = () => tx.ecosystem.update({ where: { id }, data: { graphVersion: { increment: 1 } } });
      const node = async (nodeId: string) => {
        const row = await tx.ecosystemNode.findFirst({
          where: { ...tenant, id: nodeId, removedAt: null },
          include: { project: { select: { status: true } }, external: true },
        });
        if (row === null) throw missing();
        return row;
      };
      const activeNode = async (nodeId: string) => {
        const row = await node(nodeId);
        if (row.project?.status === "ARCHIVED" || row.external?.archivedAt != null) throw conflict("Nodo archivado");
        return row;
      };
      const relation = async (relationId: string) => {
        const row = await tx.ecosystemDependency.findFirst({ where: { ...tenant, id: relationId } });
        if (row === null) throw missing();
        return row;
      };
      const nodeCapacity = async () => {
        if (await tx.ecosystemNode.count({ where: { ...tenant, removedAt: null } }) >= graphLimits.nodes)
          throw conflict("Se alcanzó el límite de nodos");
      };
      const revision = async (row: Awaited<ReturnType<typeof relation>>) => {
        const version = await bump();
        await tx.ecosystemDependencyRevision.create({ data: {
          dependencyId: row.id, actorId: userId, graphVersion: version.graphVersion,
          action: command.action === "review" ? command.review : command.action,
          snapshot: JSON.parse(JSON.stringify(row)) as Prisma.InputJsonObject,
        } });
        return row;
      };
      const retire = async (nodeId: string) => {
        const rows = await tx.ecosystemDependency.findMany({
          where: { ...tenant, outdatedAt: null, OR: [{ consumerId: nodeId }, { providerId: nodeId }] },
        });
        const version = await bump();
        await tx.ecosystemDependency.updateMany({
          where: { ...tenant, id: { in: rows.map(({ id }) => id) } }, data: { outdatedAt: now },
        });
        await tx.ecosystemDependencyRevision.createMany({ data: rows.map((row) => ({
          dependencyId: row.id, actorId: userId, graphVersion: version.graphVersion, action: command.action,
          snapshot: JSON.parse(JSON.stringify({ ...row, outdatedAt: now })) as Prisma.InputJsonObject,
        })) });
      };
      switch (command.action) {
        case "edit":
          return tx.ecosystem.update({ where: { id }, data: command.data });
        case "archive":
          return tx.ecosystem.update({ where: { id }, data: { status: "ARCHIVED", archivedAt: now, graphVersion: { increment: 1 } } });
        case "associate": {
          const project = await tx.project.findFirst({ where: { id: command.projectId, workspaceId: tenant.workspaceId, status: "ACTIVE" } });
          if (project === null) throw missing();
          const previous = await tx.ecosystemNode.findUnique({ where: { ecosystemId_projectId: { ecosystemId: id, projectId: project.id } } });
          if (previous?.removedAt === null) throw conflict("El proyecto ya está asociado");
          await nodeCapacity();
          await bump();
          return previous
            ? tx.ecosystemNode.update({ where: { id: previous.id }, data: { removedAt: null } })
            : tx.ecosystemNode.create({ data: { ...tenant, projectId: project.id, kind: "PROJECT" } });
        }
        case "removeProject": {
          const row = await node(command.nodeId);
          if (row.kind !== "PROJECT") throw missing();
          await retire(row.id);
          return tx.ecosystemNode.update({ where: { id: row.id }, data: { removedAt: now } });
        }
        case "registerExternal": {
          await nodeCapacity();
          const { endpoint: sanitizedEndpoint, ...data } = command.data;
          const external = await tx.externalSystem.create({ data: { ...data, sanitizedEndpoint, workspaceId: tenant.workspaceId } });
          await bump();
          return tx.ecosystemNode.create({ data: { ...tenant, kind: "EXTERNAL", externalId: external.id } });
        }
        case "editExternal":
        case "archiveExternal": {
          const row = await activeNode(command.nodeId);
          if (row.external === null) throw missing();
          if (command.action === "archiveExternal") {
            await retire(row.id);
            return tx.externalSystem.update({ where: { id: row.external.id }, data: { archivedAt: now } });
          }
          const { endpoint: sanitizedEndpoint, ...data } = command.data;
          if (sanitizedEndpoint !== row.external.sanitizedEndpoint) await retire(row.id);
          else await bump();
          return tx.externalSystem.update({ where: { id: row.external.id }, data: { ...data, sanitizedEndpoint } });
        }
        case "declare": {
          await activeNode(command.consumerId);
          await activeNode(command.providerId);
          if (await tx.ecosystemDependency.count({ where: tenant }) >= graphLimits.edges) throw conflict("Se alcanzó el límite de relaciones");
          const { type, description, scope, contract: details } = command.data;
          return revision(await tx.ecosystemDependency.create({ data: {
            ...tenant, consumerId: command.consumerId, providerId: command.providerId,
            type, description, scope: scope ?? null, ...(details ? { contract: details } : {}), source: "DECLARED", evidence: [],
          } }));
        }
        case "editRelation":
        case "review": {
          const row = await relation(command.relationId);
          await activeNode(row.consumerId);
          await activeNode(row.providerId);
          if (command.action === "editRelation") {
            if (row.source !== "DECLARED") throw conflict("Solo se editan relaciones declaradas");
            const { type, scope, contract: details, description } = command.data;
            const updated = await tx.ecosystemDependency.update({ where: { id: row.id }, data: {
              type, scope: scope ?? null, contract: details ?? Prisma.DbNull, description,
              review: "PENDING", outdatedAt: null,
            } });
            return revision(updated);
          }
          const snapshot = await ecosystemSnapshot(tx, tenant.workspaceId, id);
          if (command.review === "CONFIRMED" && snapshot.edges.find(({ id }) => id === row.id)?.outdated)
            throw conflict("No se puede confirmar una relación obsoleta");
          return revision(await tx.ecosystemDependency.update({ where: { id: row.id }, data: { review: command.review } }));
        }
        case "analyze": {
          const request = command.data;
          const snapshot = await ecosystemSnapshot(tx, tenant.workspaceId, id);
          if (request.targets.some((target) => !snapshot.nodes.some((item) => item.id === target && !item.archived))) throw missing();
          const intelligent = request.mode === "INTELLIGENT";
          let machineId: string | null = null;
          if (intelligent) {
            const locations = await tx.projectAnalysis.findMany({
              where: { workspaceId: tenant.workspaceId, id: { in: snapshot.reports.filter((report) => report.eligibleForAi).map((report) => report.analysisId) },
                location: { machine: { status: "ACTIVE" } } },
              select: { location: { select: { machineId: true } } },
            });
            const machines = new Set(locations.map(({ location }) => location.machineId));
            if (machines.size !== 1 || locations.length !== snapshot.reports.length)
              throw conflict("La IA requiere informes autorizados de una misma máquina activa");
            machineId = locations[0]!.location.machineId;
          }
          const inputHash = inputDigest([ecosystem.graphVersion, snapshot, request, machineId]);
          const existing = await tx.ecosystemAnalysis.findFirst({
            where: { ...tenant, inputHash, OR: [{ status: { in: ["PENDING", "RUNNING", "COMPLETED", "PARTIAL"] } }, { activeSessionId: { not: null } }] },
            select: { id: true, status: true },
          });
          return existing ?? tx.ecosystemAnalysis.create({
            data: { ...tenant, requestedById: userId, machineId, kind: request.kind, mode: request.mode,
              consentAt: intelligent ? now : null, graphVersion: ecosystem.graphVersion, inputHash, request, snapshot },
            select: { id: true, status: true },
          });
        }
        case "cancel":
        case "resume": {
          const analysis = await tx.ecosystemAnalysis.findFirst({ where: { ...tenant, id: command.analysisId },
            include: { machine: { include: { providerObservation: true } } } });
          if (analysis === null) throw missing();
          if (command.action === "cancel") {
            if (analysis.status !== "PENDING" && analysis.status !== "RUNNING") throw conflict("El análisis ya terminó");
            return tx.ecosystemAnalysis.update({ where: { id: analysis.id }, data: {
              cancelRequestedAt: analysis.cancelRequestedAt ?? now,
              ...(analysis.status === "PENDING" ? { status: "CANCELLED", completedAt: now } : {}),
            }, select: { id: true, status: true } });
          }
          if (analysis.status !== "BLOCKED" || analysis.requestedById !== userId || analysis.cancelRequestedAt || !analysis.consentAt
            || analysis.activeSessionId || analysis.machine?.status !== "ACTIVE" || analysis.machine.providerPauseCode || analysis.attempt >= 3
            || analysis.modelRequestCount >= 5
            || !analysis.errorCode || !/^(?:MODEL_|OPENCODE_|ENGINE_)/u.test(analysis.errorCode))
            throw conflict("El análisis no puede reanudarse todavía");
          const current = await ecosystemSnapshot(tx, tenant.workspaceId, id);
          if (!current.reports.length || current.reports.some(({ eligibleForAi }) => !eligibleForAi)
            || inputDigest([ecosystem.graphVersion, current, analysis.request, analysis.machineId]) !== analysis.inputHash)
            throw conflict("El alcance del análisis o el acceso a su evidencia cambió");
          const events = z.array(z.record(z.string(), z.json())).parse(analysis.events);
          const requested = events.findLast(({ type }) => type === "model.requested");
          const fixed = modelName(z.object({ model: modelReference }).safeParse(requested?.selection).data?.model);
          if (fixed && !recoveryModelAvailable(analysis.machine?.providerObservation ?? null, fixed))
            throw conflict("El modelo fijado no está disponible en un diagnóstico vigente");
          return tx.ecosystemAnalysis.update({ where: { id: analysis.id }, data: {
            status: "PENDING", completedAt: null, errorCode: null,
            ...(fixed ? { events: [...events, { type: "model.recovery_authorized", at: now.toISOString(), model: fixed }] } : {}),
          }, select: { id: true, status: true } });
        }
      }
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (isPrismaUniqueError(error) || (error as { code?: string })?.code === "P2034") {
      throw conflict("El registro ya existe o cambió durante la operación; actualice e inténtelo de nuevo");
    }
    throw error;
  }
}
