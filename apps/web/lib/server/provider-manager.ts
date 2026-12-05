import { getPrisma } from "@multi-agent-platform/database";
import { z } from "zod";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { ServiceError } from "./errors.ts";
import { key } from "./collaboration-protocol.ts";
import { readModelImpact } from "./provider-models.ts";
import { readFamilyUsage } from "./provider-usage.ts";
import { recoverableProviderCodes } from "./provider-recovery.ts";
import { feedbackPlan } from "./collaboration-feedback.ts";

const id = z.string().regex(/^[\w./:-]{1,150}$/u);
const model = z.object({ id, providerID: id });
const observation = z.object({ engine: z.literal("opencode"), service: z.string().max(30), version: z.string().max(33).nullable(),
  authentication: z.enum(["UNKNOWN", "AUTH_REQUIRED"]), requested: id.nullable(), catalog: z.string().max(30),
  selection: z.string().max(30), complete: z.boolean().optional(),
  providers: z.array(z.object({ id, activation: z.enum(["auto", "enabled", "disabled"]) })).max(100),
  models: z.array(model.extend({ enabled: z.boolean(), deprecated: z.boolean() })).max(1000),
  defaultModel: model.nullable(), resolved: model.nullable() });
const details = { name: z.string().trim().min(1).max(60).regex(/^[\p{L}\p{N} _.-]+$/u), providerId: id,
  preferredModel: id.nullable() };
const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), ...details }).strict(),
  z.object({ action: z.literal("edit"), id: key, ...details }).strict(),
  z.object({ action: z.enum(["archive", "select"]), id: key }).strict(),
]);

export async function changeConnectionProfile(userId: string, workspaceId: string, input: unknown, db = getPrisma()) {
  const command = commandSchema.parse(input);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${workspaceId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "workspaceMembership" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${userId} FOR SHARE`;
    await requireWorkspaceOwner(userId, workspaceId, tx);
    if (command.action === "create" || command.action === "edit") {
      const { name, providerId, preferredModel } = command;
      if (preferredModel && !preferredModel.startsWith(`${providerId}/`))
        throw new ServiceError("CONFLICT", "El modelo y el proveedor no coinciden", 409);
      const data = { name, providerId, preferredModel };
      if (command.action === "create") {
        if (await tx.connectionProfile.count({ where: { workspaceId, archivedAt: null } }) >= 30)
          throw new ServiceError("CONFLICT", "Límite de perfiles activos", 409);
        return tx.connectionProfile.create({ data: { ...data, workspaceId } });
      }
      const updated = await tx.connectionProfile.updateMany({ where: { id: command.id, workspaceId, archivedAt: null }, data });
      if (updated.count) return { id: command.id };
    } else if (await tx.connectionProfile.count({ where: { id: command.id, workspaceId, archivedAt: null } })) {
      if (command.action === "select") await tx.connectionProfile.updateMany({ where: { workspaceId, selected: true }, data: { selected: false } });
      return tx.connectionProfile.update({ where: { id: command.id }, data: command.action === "select" ? { selected: true }
        : { archivedAt: new Date(), selected: false } });
    }
    throw new ServiceError("NOT_FOUND", "Perfil no disponible", 404);
  });
}

export async function readProviderManager(userId: string, workspaceId: string, db = getPrisma(), days = 30) {
  return db.$transaction(async (tx) => {
    const membership = await requireActiveMembership(userId, workspaceId, tx);
    const locations = await tx.projectLocation.findMany({ where: { workspaceId }, distinct: ["machineId"],
      select: { machineId: true }, take: 30 });
    const machineIds = locations.map(({ machineId }) => machineId);
    const machines = await tx.localMachine.findMany({ where: { id: { in: machineIds } }, select: {
      id: true, providerPauseCode: true, providerPausedAt: true, providerRetryNotBefore: true, providerObservation: true,
    } });
    const profiles = await tx.connectionProfile.findMany({ where: { workspaceId, archivedAt: null },
      orderBy: [{ selected: "desc" }, { name: "asc" }], take: 30 });
    const fields = { id: true, status: true, modelRequestCount: true, errorCode: true, activeSessionId: true, completedAt: true, createdAt: true } as const;
    const visible = { status: { in: ["PENDING", "RUNNING", "BLOCKED"] as ("PENDING" | "RUNNING" | "BLOCKED")[] } };
    const project = await tx.projectAnalysis.findMany({ where: { workspaceId, mode: "INTELLIGENT", ...visible },
      orderBy: { createdAt: "desc" }, take: 30, select: { ...fields, projectId: true, stage: true, checkpoint: true,
        location: { select: { machineId: true } } } });
    const ecosystem = await tx.ecosystemAnalysis.findMany({ where: { workspaceId, mode: "INTELLIGENT", ...visible },
      orderBy: { createdAt: "desc" }, take: 30, select: { ...fields, kind: true, machineId: true, ecosystemId: true, checkpoint: true } });
    const collaboration = await tx.collaborationExecution.findMany({ where: { workspaceId, ...visible },
      orderBy: { createdAt: "desc" }, take: 30, select: { ...fields, taskId: true, snapshot: true, consentRevokedAt: true, cancelRequestedAt: true,
        checkpoint: true, orchestrationPlanId: true, machineId: true, turns: { where: { status: { not: "COMPLETED" } },
          orderBy: { position: "asc" }, take: 1, select: { kind: true, model: true, interruption: true } } } });
    const globalBusy = { OR: [{ status: "RUNNING" as const, leaseExpiresAt: { gte: new Date() } }, { activeSessionId: { not: null } }] };
    const slots = await tx.projectAnalysis.count({ where: { workspaceId, ...globalBusy } })
      + await tx.ecosystemAnalysis.count({ where: { workspaceId, ...globalBusy } })
      + await tx.collaborationExecution.count({ where: { workspaceId, ...globalBusy } });
    const turns = await tx.collaborationTurn.groupBy({ by: ["kind", "status"], where: { workspaceId }, _count: true });
    const jobs = [...project.map(({ location, checkpoint, stage, ...job }) => ({ ...job, machineId: location.machineId, kind: "PROJECT",
      stage, checkpoint: Boolean(checkpoint), model: null, capacity: null, recovery: "ANALYZER" })),
    ...ecosystem.map(({ kind, checkpoint, ...job }) => ({ ...job, kind: kind === "IMPACT" ? "IMPACT" : "ECOSYSTEM",
      stage: null, checkpoint: Boolean(checkpoint && Object.keys(checkpoint).length), model: null, capacity: null, recovery: "ANALYZER" })),
    ...collaboration.map(({ orchestrationPlanId, checkpoint, snapshot, turns, consentRevokedAt, cancelRequestedAt, ...job }) => ({
      ...job, kind: orchestrationPlanId ? "ORCHESTRATION" : "COLLABORATION",
      stage: turns[0]?.kind ?? null, checkpoint: Array.isArray(checkpoint) && checkpoint.length > 0,
      model: z.object({ id, providerID: id, requested: id.nullable().optional() }).safeParse(turns[0]?.model).data ?? null,
      capacity: feedbackPlan.safeParse(snapshot).data?.promptLimit ?? 4,
      recovery: !consentRevokedAt && !cancelRequestedAt && !job.activeSessionId && job.status === "BLOCKED"
        && recoverableProviderCodes.some((code) => code === job.errorCode) ? "WORKSPACE_OWNER" : null,
    }))];
    const events = await tx.providerEvent.findMany({ where: { machineId: { in: machineIds }, OR: [
      { executionId: null }, { executionId: { in: jobs.map(({ id }) => id) } },
    ] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30,
    select: { id: true, createdAt: true, source: true, kind: true, code: true, executionId: true, retryNotBefore: true } });
    const { _sum: projectBudget } = await tx.projectAnalysis.aggregate({ where: { workspaceId }, _sum: { modelRequestCount: true } });
    const { _sum: ecosystemBudget } = await tx.ecosystemAnalysis.aggregate({ where: { workspaceId }, _sum: { modelRequestCount: true } });
    const { _sum: collabBudget } = await tx.collaborationExecution.aggregate({ where: { workspaceId }, _sum: { modelRequestCount: true } });
    const observed = machines.map(({ providerObservation, ...machine }) => ({ ...machine, checkedAt: providerObservation?.checkedAt ?? null,
      stale: !providerObservation || Date.now() - providerObservation.checkedAt.getTime() > 60_000,
      observation: observation.safeParse(providerObservation?.snapshot).data ?? null }));
    const modelImpact = await readModelImpact(tx, workspaceId, observed);
    const usage = await readFamilyUsage(tx, workspaceId, days);
    return { role: membership.role, engine: "opencode", profiles, events, modelImpact, usage,
      account: { identity: "UNKNOWN", subscription: "UNKNOWN", quota: null, cost: null, tokens: null },
      machines: observed,
      jobs: jobs.map(({ activeSessionId, ...job }) => ({ ...job, reconciliationRequired: activeSessionId !== null && job.status !== "RUNNING" })),
      metrics: { slotsInWorkspace: slots, globalCapacity: 2, turns, budgetReserved: (projectBudget.modelRequestCount ?? 0)
        + (ecosystemBudget.modelRequestCount ?? 0) + (collabBudget.modelRequestCount ?? 0) } };
  }, { isolationLevel: "RepeatableRead" });
}
