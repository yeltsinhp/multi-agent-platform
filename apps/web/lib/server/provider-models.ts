import { z } from "zod";
import type { Prisma } from "@multi-agent-platform/database";
import { planDocument } from "./orchestration-plan.ts";

const id = z.string().regex(/^[\w./:-]{1,150}$/u);
export const modelReference = z.object({ id, providerID: id });
export const providerCatalog = z.object({ service: z.string(), catalog: z.string(), requested: id.nullable(),
  complete: z.boolean().optional(),
  defaultModel: modelReference.nullable(), resolved: modelReference.nullable(),
  models: z.array(modelReference.extend({ enabled: z.boolean(), deprecated: z.boolean() })).max(1000) });
export type Catalog = z.infer<typeof providerCatalog>;
export function catalogModelState(catalog: Catalog | undefined, checkedAt: Date | null, model: string | null, now = Date.now()) {
  if (!checkedAt || !catalog || catalog.service !== "AVAILABLE" || catalog.catalog !== "OBSERVED" || !catalog.models.length
    || catalog.complete === false || catalog.models.length >= 1000) return "UNKNOWN";
  if (checkedAt.getTime() > now || now - checkedAt.getTime() > 60_000) return "STALE";
  if (!model) return "UNKNOWN";
  const matches = catalog.models.filter(({ providerID, id }) => `${providerID}/${id}` === model);
  if (matches.length > 1) return "UNKNOWN";
  if (matches[0]?.enabled && !matches[0].deprecated) return "AVAILABLE";
  return catalog.complete === true ? "UNAVAILABLE" : "UNKNOWN";
}

export const pinnedModel = z.object({ model: z.string().nullable() });
export const modelName = (value: z.infer<typeof modelReference> | null | undefined) => value ? `${value.providerID}/${value.id}` : null;
export const inheritedModel = (catalog: Catalog | undefined) => catalog?.requested ?? modelName(catalog?.defaultModel);

export function recoveryModelAvailable(observation: { snapshot: unknown; checkedAt: Date } | null, model: string) {
  return model.startsWith("openai/") &&
    catalogModelState(providerCatalog.safeParse(observation?.snapshot).data, observation?.checkedAt ?? null, model) === "AVAILABLE";
}

export async function readModelImpact(tx: Prisma.TransactionClient, workspaceId: string, machines: readonly {
  id: string; checkedAt: Date | null; observation: unknown;
}[]) {
  const assignments = await tx.specialistAssignment.findMany({ where: { workspaceId, enabled: true, project: { status: "ACTIVE" },
    version: { published: true, definition: { status: "ACTIVE", kind: { not: "SKILL" } } } },
    select: { id: true, projectId: true, version: { select: { content: true, id: true, definition: { select: { slug: true } } } } } });
  const locations = await tx.projectLocation.findMany({ where: { workspaceId, status: "VERIFIED" }, select: { machineId: true, projectId: true } });
  const plans = await tx.orchestrationPlan.findMany({ where: { workspaceId, cancelledAt: null,
    status: { in: ["READY_FOR_APPROVAL", "APPROVED"] }, OR: [{ startedAt: null }, {
      executions: { some: { status: { in: ["PENDING", "BLOCKED", "RUNNING"] } } },
    }] }, select: { id: true, version: true, pausedAt: true, startedAt: true, status: true, document: true, taskId: true,
      executions: { where: { status: { in: ["PENDING", "BLOCKED", "RUNNING"] } }, select: {
        id: true, machineId: true, orchestrationUnitId: true, turns: { orderBy: { position: "desc" },
          select: { id: true, model: true, status: true, participantId: true } },
      } } } });
  const participants = await tx.collaborationParticipant.findMany({ where: { workspaceId, withdrawnAt: null, taskId: { in: plans.map(({ taskId }) => taskId) } },
    select: { id: true, taskId: true, snapshot: true, manifestId: true } });
  const rows = [];
  for (const machine of machines) {
    const catalog = providerCatalog.safeParse(machine.observation).data;
    const projects = new Set(locations.filter(({ machineId }) => machineId === machine.id).map(({ projectId }) => projectId));
    const state = (requested: string | null) => catalogModelState(catalog, machine.checkedAt, requested);
    const agents = assignments.filter(({ projectId }) => projects.has(projectId)).flatMap((assignment) => {
      const explicit = pinnedModel.safeParse(assignment.version.content).data?.model ?? null;
      const model = explicit ?? inheritedModel(catalog);
      return state(model) !== "UNAVAILABLE" ? [] : [{ assignmentId: assignment.id, projectId: assignment.projectId,
        agent: assignment.version.definition.slug, versionId: assignment.version.id, model, source: explicit ? "AGENT_VERSION" : "WORKER_INHERITED" }];
    });
    const affectedPlans = plans.flatMap((plan) => {
      const document = planDocument.safeParse(plan.document).data;
      if (!document) return [];
      return document.units.flatMap((unit) => {
        const execution = plan.executions.find(({ orchestrationUnitId }) => orchestrationUnitId === unit.id);
        if (execution ? execution.machineId !== machine.id : plan.startedAt || !projects.has(unit.projectId)) return [];
        return [unit.participantId, unit.reviewerId].flatMap((id) => {
          if (!id) return [];
          const actor = participants.find((item) => item.id === id && item.taskId === plan.taskId)
            ?? document.proposedTeam?.find((item) => item.id === id);
          const turn = execution?.turns.find((item) => item.participantId === id && item.status !== "COMPLETED");
          if (!actor || (execution && !turn)) return [];
          const previous = execution?.turns.find((item) => item.participantId === id && item.status === "COMPLETED");
          const fixed = modelReference.safeParse(turn?.model ?? previous?.model).data;
          const explicit = pinnedModel.safeParse(actor?.snapshot).data?.model;
          const model = modelName(fixed) ?? explicit ?? inheritedModel(catalog);
          return state(model) !== "UNAVAILABLE" ? [] : [{ planId: plan.id, version: plan.version, taskId: plan.taskId,
            unitId: unit.id, projectId: unit.projectId, executionId: execution?.id ?? null, turnId: turn?.id ?? null,
            manifestId: actor?.manifestId ?? null, model, state: plan.pausedAt ? "PAUSED" : plan.status,
            source: fixed ? "TURN_SNAPSHOT" : explicit ? "AGENT_VERSION" : "WORKER_INHERITED" }];
        });
      });
    });
    rows.push({ machineId: machine.id, checkedAt: machine.checkedAt, catalogState: state(inheritedModel(catalog)), agents, plans: affectedPlans });
  }
  return rows;
}
