import { z } from "zod";
import type { Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { authorizeCollaborationEvidence } from "./collaboration-evidence.ts";
import { type PlanDocument, type WorkUnit, scheduleUnits } from "./orchestration-plan.ts";

type UnitJob = {
  id: string;
  orchestrationUnitId: string | null;
  machineId: string;
  requestedById: string;
  status: string;
  attempt: number;
  modelRequestCount: number;
  consentRevokedAt: Date | null;
  cancelRequestedAt: Date | null;
};
type Scope = { workspaceId: string; taskId: string };

export async function pendingAuthorization(tx: Prisma.TransactionClient, { workspaceId, taskId }: Scope,
  document: PlanDocument, unit: WorkUnit, job: UnitJob, approvedById: string | null) {
  const scope = { workspaceId, taskId };
  if (job.cancelRequestedAt || job.consentRevokedAt) return "AUTHORIZATION_REVOKED";
  if (!approvedById) return "AUTHORIZATION_REVOKED";
  const authorizers = [...new Set([job.requestedById, approvedById])];
  if (await tx.workspaceMembership.count({ where: { workspaceId: scope.workspaceId, userId: { in: authorizers },
    status: "ACTIVE", role: "OWNER", workspace: { status: "ACTIVE" } } }) !== authorizers.length) return "AUTHORIZATION_REVOKED";
  const machine = await tx.localMachine.findUnique({ where: { id: job.machineId }, select: { status: true, providerPauseCode: true } });
  if (machine?.status !== "ACTIVE") return "ACCESS_REVOKED";
  if (machine.providerPauseCode) return "PROVIDER_PAUSED";
  const participants = await tx.collaborationParticipant.findMany({ where: { ...scope,
    id: { in: [...new Set([unit.participantId, unit.reviewerId ?? unit.participantId])] },
    withdrawnAt: null, assignment: { enabled: true, project: { status: "ACTIVE" }, version: { definition: { status: "ACTIVE" } } },
  } });
  if (participants.length !== (unit.reviewerId ? 2 : 1) || participants.some(({ id, snapshot }) =>
    document.pins.find((pin) => pin.id === id)?.snapshotDigest !== digest(snapshot))) return "PARTICIPANT_REVOKED";
  const graph = z.object({ ecosystemId: z.string(), graphVersion: z.number().int() }).safeParse(document.inferredScope);
  if (graph.success && !await tx.ecosystem.count({ where: { workspaceId: scope.workspaceId, id: graph.data.ecosystemId,
    graphVersion: graph.data.graphVersion, status: "ACTIVE" } })) return "SCOPE_CHANGED";
  try {
    for (const participant of participants) for (const pin of unit.evidence)
      await authorizeCollaborationEvidence(tx, scope, pin, participant, job.machineId, false);
  } catch (error) {
    if (error instanceof Error && /^(ACCESS_REVOKED|INSUFFICIENT_EVIDENCE|EVIDENCE_SHARE_REQUIRED)$/u.test(error.message)) return error.message;
    throw error;
  }
  return null;
}

export async function inspectReadyUnits(tx: Prisma.TransactionClient, { workspaceId, taskId, approvedById }: Scope & { approvedById: string | null }, document: PlanDocument,
  jobs: readonly UnitJob[], conflicts: ReadonlySet<string>) {
  const scope = { workspaceId, taskId };
  const byUnit = new Map(jobs.map((job) => [job.orchestrationUnitId, job]));
  const statuses = new Map(jobs.map((job) => [job.orchestrationUnitId!, job.status]));
  const reasons = new Map<string, string>();
  const eligible: string[] = [];
  for (const unit of scheduleUnits(document.units, statuses, conflicts)) {
    const job = byUnit.get(unit.id)!;
    let reason = job.attempt >= 3 ? "RECOVERY_LIMIT" : job.modelRequestCount >= unit.promptLimit
      ? "MODEL_REQUEST_LIMIT" : await pendingAuthorization(tx, scope, document, unit, job, approvedById);
    const parent = unit.delegateFrom ?? unit.answerTo;
    if (!reason && parent) {
      const predecessor = byUnit.get(parent);
      const request = predecessor && await tx.collaborationEntry.findFirst({ where: { ...scope, executionId: predecessor.id,
        kind: unit.delegateFrom ? "DELEGATION_REQUEST" : "QUESTION", visibility: "DIRECTED",
        payload: { path: ["requestedUnitId"], equals: unit.id }, recipients: { some: { participantId: unit.participantId } } },
      select: { participant: { select: { assignmentId: true, withdrawnAt: true, assignment: { select: { enabled: true } } } } } });
      if (!request?.participant) reason = "REQUEST_NOT_AUTHORIZED";
      else if (unit.delegateFrom) {
        const target = await tx.collaborationParticipant.findFirstOrThrow({ where: { ...scope, id: unit.participantId } });
        if (request.participant.withdrawnAt || !request.participant.assignment.enabled || !await tx.specialistDelegation.count({
          where: { workspaceId: scope.workspaceId, projectId: unit.projectId, enabled: true,
            fromId: request.participant.assignmentId, toId: target.assignmentId },
        })) reason = "DELEGATION_REVOKED";
      }
    }
    if (reason) reasons.set(unit.id, reason);
    else eligible.push(job.id);
  }
  return { eligible, reasons };
}
