import { getPrisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { requireWorkspaceOwner } from "./memberships.ts";
import { ServiceError } from "./errors.ts";
import { assertFeedbackTestDatabase, feedbackPlan } from "./collaboration-feedback.ts";
import { authorizeCollaborationEvidence } from "./collaboration-evidence.ts";
import { planDocument } from "./orchestration-plan.ts";
import { inspectReadyUnits } from "./orchestration-readiness.ts";
import { consolidateOrchestration } from "./orchestration-results.ts";
import { unresolvedConflictStates } from "./collaboration-decisions.ts";
import { catalogModelState, inheritedModel, modelName, modelReference, pinnedModel, providerCatalog } from "./provider-models.ts";

export const recoverableProviderCodes = ["PROVIDER_401", "PROVIDER_429", "ENGINE_PAUSED"] as const;
export const providerRecoveryCommand = z.object({ action: z.literal("recoverWork"), executionId: z.string().min(1).max(150) }).strict();
const fail = (reason: string) => new ServiceError("CONFLICT", `No se puede recuperar el trabajo (${reason})`, 409);
const historical = z.object({ participants: z.array(z.string()).length(3), evidenceId: z.string(),
  mode: z.enum(["SEQUENTIAL", "NETWORK"]) });

export async function recoverCollaboration(userId: string, workspaceId: string, executionId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const initial = await tx.collaborationExecution.findFirst({ where: { id: executionId, workspaceId }, select: { taskId: true } });
    if (!initial) {
      await requireWorkspaceOwner(userId, workspaceId, tx);
      throw new ServiceError("NOT_FOUND", "Trabajo no disponible", 404);
    }
    const scope = { workspaceId, taskId: initial.taskId };
    await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${initial.taskId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${workspaceId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "workspaceMembership" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${userId} FOR SHARE`;
    await requireWorkspaceOwner(userId, workspaceId, tx);
    await assertFeedbackTestDatabase(tx);
    const job = await tx.collaborationExecution.findFirstOrThrow({ where: { ...scope, id: executionId },
      include: { board: { include: { task: true } },
        turns: { orderBy: { position: "asc" } }, orchestrationPlan: { include: { executions: true } } } });
    await tx.$queryRaw`SELECT id FROM "localMachine" WHERE id = ${job.machineId} FOR SHARE`;
    const machine = await tx.localMachine.findUniqueOrThrow({ where: { id: job.machineId }, include: { providerObservation: true } });
    if (job.cancelRequestedAt || job.consentRevokedAt || job.board.closedAt || !["READY", "IN_REVIEW"].includes(job.board.task.status))
      throw fail("AUTHORIZATION_REVOKED");
    if (job.activeSessionId) throw fail("SESSION_RECONCILIATION_REQUIRED");
    if (machine.status !== "ACTIVE" || machine.providerPauseCode) throw fail("PROVIDER_PAUSED");
    const prior = await tx.providerEvent.findFirst({ where: { machineId: job.machineId, executionId, kind: "WORK_RECOVERY_AUTHORIZED" },
      orderBy: { createdAt: "desc" } });
    if (job.status === "PENDING" && prior) return { id: executionId, status: "PENDING" };
    const modelRestored = prior && job.errorCode === "MODEL_UNAVAILABLE";
    if (job.status !== "BLOCKED" || (!modelRestored && !recoverableProviderCodes.some((code) => code === job.errorCode)) || job.leaseToken)
      throw fail("NOT_RECOVERABLE");
    if (job.attempt >= 3) throw fail("RECOVERY_LIMIT");
    if (digest(job.snapshot) !== job.snapshotDigest) throw fail("SNAPSHOT_CHANGED");
    if (!await tx.workspaceMembership.count({ where: { workspaceId, userId: job.requestedById, role: "OWNER", status: "ACTIVE" } }))
      throw fail("AUTHORIZATION_REVOKED");

    const feedback = feedbackPlan.safeParse(job.snapshot).data;
    const legacy = feedback ? undefined : historical.safeParse(job.snapshot).data;
    if (!feedback && !legacy) throw fail("SNAPSHOT_CHANGED");
    if (job.modelRequestCount >= (feedback?.promptLimit ?? 4)) throw fail("MODEL_REQUEST_LIMIT");
    const turn = job.turns.find(({ status }) => status !== "COMPLETED");
    if (feedback && (!turn || !["PENDING", "BLOCKED"].includes(turn.status) || turn.resultId ||
      (turn.dependencyId && !job.turns.some((item) => item.id === turn.dependencyId && item.status === "COMPLETED"))))
      throw fail("TURN_NOT_READY");
    const checkpoint = z.array(z.object({ entryId: z.string() })).safeParse(job.checkpoint).data;
    if (!checkpoint || checkpoint.length >= 3 && legacy) throw fail("CHECKPOINT_INVALID");
    const actorId = turn?.participantId ?? legacy?.participants[checkpoint.length];
    const actors = [...new Set([actorId, feedback?.verifierId, feedback?.responsibleId, ...legacy?.participants ?? []]
      .filter((id): id is string => Boolean(id)))];
    const participants = await tx.collaborationParticipant.findMany({ where: { ...scope, id: { in: actors }, withdrawnAt: null,
      assignment: { enabled: true, project: { status: "ACTIVE" } } }, include: { manifest: true } });
    if (!actorId || participants.length !== actors.length) throw fail("PARTICIPANT_REVOKED");
    const evidenceId = feedback?.evidenceId ?? legacy!.evidenceId;
    const legacyEvidence = legacy ? await tx.projectAnalysisEvidence.findFirst({ where: { id: evidenceId, analysis: { workspaceId } } }) : null;
    const evidenceDigest = feedback?.evidenceDigest ?? legacyEvidence?.digest;
    if (!evidenceDigest) throw fail("INSUFFICIENT_EVIDENCE");
    const pin = z.object({ versionId: z.string(), definitionId: z.string(), digest: z.string(), manifestDigest: z.string(), effectivePermissions: z.tuple([]),
      skills: z.array(z.object({ definitionId: z.string(), versionId: z.string(), digest: z.string() })) });
    for (const participant of participants) {
      const snap = pin.safeParse(participant.snapshot).data;
      if (!snap || participant.manifest.digest !== snap.manifestDigest || digest(participant.manifest.document) !== snap.manifestDigest
        || !await tx.specialistVersion.count({ where: { id: snap.versionId, definitionId: snap.definitionId, published: true,
          digest: snap.digest, definition: { status: "ACTIVE", workspaceId } } })) throw fail("PIN_REVOKED");
      for (const skill of snap.skills) if (!await tx.specialistSkillLink.count({ where: {
        assignmentId: participant.assignmentId, definitionId: skill.definitionId, enabled: true,
        version: { definition: { status: "ACTIVE" } },
      } }) || !await tx.specialistVersion.count({ where: { id: skill.versionId, definitionId: skill.definitionId,
        digest: skill.digest, published: true } })) throw fail("SKILL_REVOKED");
      for (const ref of [{ id: evidenceId, digest: evidenceDigest }, ...feedback?.additionalEvidence ?? []]) {
        try { await authorizeCollaborationEvidence(tx, scope, ref, participant, job.machineId, true); }
        catch { throw fail("EVIDENCE_NOT_AUTHORIZED"); }
      }
    }
    const observation = machine.providerObservation;
    const catalog = providerCatalog.safeParse(observation?.snapshot).data;
    const fixed = modelReference.safeParse(turn?.model).data;
    const legacyRejected = legacy ? await tx.providerEvent.findFirst({ where: { machineId: job.machineId, executionId,
      kind: "LEGACY_MODEL_REJECTED" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }) : null;
    const actor = participants.find(({ id }) => id === actorId);
    const model = modelName(fixed) ?? legacyRejected?.code ?? pinnedModel.safeParse(actor?.snapshot).data?.model ?? inheritedModel(catalog);
    if (!model?.startsWith("openai/") || catalogModelState(catalog, observation?.checkedAt ?? null, model) !== "AVAILABLE")
      throw fail("MODEL_UNAVAILABLE_OR_DIAGNOSTIC_REQUIRED");
    if (turn?.conflictId && !await tx.collaborationConflict.count({ where: { ...scope, id: turn.conflictId, status: "OPEN" } }))
      throw fail("CONFLICT_CHANGED");
    const plan = job.orchestrationPlan;
    if (plan) {
      const document = planDocument.safeParse(plan.document).data;
      if (!document || digest(plan.document) !== plan.digest || plan.status !== "APPROVED" || !plan.approvedAt ||
        !plan.startedAt || plan.pausedAt || plan.cancelledAt) throw fail("PLAN_NOT_READY");
      const conflicts = await tx.collaborationConflict.findMany({ where: { ...scope, status: { in: unresolvedConflictStates } }, select: { scopeKey: true } });
      const { eligible } = await inspectReadyUnits(tx, plan, document,
        plan.executions.map((item) => item.id === job.id ? { ...item, status: "PENDING" } : item),
        new Set(conflicts.map(({ scopeKey }) => scopeKey)));
      if (!eligible.includes(job.id)) throw fail("UNIT_NOT_READY");
    }
    if (!await tx.collaborationExecution.updateMany({ where: { ...scope, id: job.id, status: "BLOCKED",
      activeSessionId: null, leaseToken: null, consentRevokedAt: null, cancelRequestedAt: null },
      data: { status: "PENDING", errorCode: null, completedAt: null } }).then(({ count }) => count)) throw fail("EXECUTION_CHANGED");
    if (turn) await tx.collaborationTurn.update({ where: { id: turn.id }, data: { status: "PENDING",
      errorCode: null, leaseToken: null, completedAt: null, model: { id: model.slice(7), providerID: "openai",
        source: "RECOVERY_SNAPSHOT", previous: turn.model, previousSessionId: turn.sessionId,
        previousErrorCode: turn.errorCode } } });
    if (turn?.reviewId) await tx.collaborationReview.update({ where: { id: turn.reviewId }, data: {
      status: turn.kind === "CORRECT" ? "CHANGES_REQUESTED" : "PENDING",
    } });
    await tx.providerEvent.create({ data: { machineId: job.machineId, executionId, kind: "WORK_RECOVERY_AUTHORIZED",
      source: "WORKSPACE_OWNER", code: job.errorCode } });
    if (legacy) await tx.providerEvent.create({ data: { machineId: job.machineId, executionId,
      kind: "LEGACY_RECOVERY_MODEL", source: "WORKSPACE_OWNER", code: model } });
    if (plan) await consolidateOrchestration(tx, plan.id);
    return { id: job.id, status: "PENDING" };
  });
}
