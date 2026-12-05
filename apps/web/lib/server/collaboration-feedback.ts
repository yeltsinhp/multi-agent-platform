import { getPrisma, type Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { key } from "./collaboration-protocol.ts";
import { requireWorkspaceOwner } from "./memberships.ts";
import { evidencePin } from "./collaboration-evidence.ts";

export const feedbackPlan = z.object({
  mode: z.enum(["SEMANTIC_REVIEW", "CONFLICT_REVIEW", "ORCHESTRATION"]),
  targetId: key, responsibleId: key.optional(), verifierId: key, evidenceId: key, evidenceDigest: key,
  additionalEvidence: z.array(evidencePin).max(7).optional(),
  ecosystemReports: z.array(evidencePin).max(2).optional(),
  promptLimit: z.number().int().min(1).max(6),
  unit: z.object({ id: key, objective: z.string().max(400), criteria: z.array(z.string()).max(12) }).optional(),
}).strict().refine(({ evidenceId, additionalEvidence, ecosystemReports }) => {
  const ids = [evidenceId, ...[...additionalEvidence ?? [], ...ecosystemReports ?? []].map(({ id }) => id)];
  return new Set(ids).size === ids.length;
});

const reason = z.string().trim().min(8).max(400);
export const reviewAnswer = z.object({
  reviewedId: key, evidenceId: key, verdict: z.enum(["APPROVED", "CHANGES_REQUESTED", "REJECTED", "INSUFFICIENT_EVIDENCE", "BLOCKED"]),
  reason, incorrect: z.array(reason).max(3), preserve: z.array(reason).max(3), criteria: z.array(reason).max(3),
}).strict().refine((value) => !["CHANGES_REQUESTED", "REJECTED"].includes(value.verdict)
  || (value.incorrect.length > 0 && value.criteria.length > 0));
export const correctionAnswer = z.object({
  originalId: key, feedbackId: key, evidenceId: key, content: z.string().trim().min(8).max(650), changes: reason,
}).strict();
export const conflictAnswer = z.object({
  publicationIds: z.array(key).min(2).max(12), evidenceId: key,
  candidateId: key.nullable(), reason, alternatives: z.array(reason).min(2).max(12),
  constraintsSatisfied: z.boolean(),
  disposition: z.enum(["SELECT", "REJECT_ALL", "COMBINE", "PARTIAL", "NEED_INFORMATION"]).optional(),
  combinedOption: key.optional(),
}).strict().refine((value) => !value.disposition ||
  ((value.disposition === "SELECT") === Boolean(value.candidateId)
    && (value.disposition === "COMBINE") === Boolean(value.combinedOption)));

// Entrada de ejecución reservada al banco de pruebas; no es un comando HTTP.
export async function enqueueFeedback(input: {
  workspaceId: string; taskId: string; userId: string; machineId: string; consent: true;
  plan: z.input<typeof feedbackPlan>; controlledOriginal?: true;
}, db = getPrisma()) {
  const scope = { workspaceId: input.workspaceId, taskId: input.taskId };
  const plan = feedbackPlan.parse(input.plan);
  if (plan.mode === "ORCHESTRATION" || plan.unit) throw new Error("USE_APPROVED_PLAN");
  return db.$transaction(async (tx) => {
    await assertFeedbackTestDatabase(tx);
    await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${input.taskId} AND "workspaceId" = ${input.workspaceId} FOR UPDATE`;
    await requireWorkspaceOwner(input.userId, input.workspaceId, tx);
    const board = await tx.collaborationBoard.findFirstOrThrow({ where: { ...scope, closedAt: null,
      task: { status: { in: ["READY", "IN_REVIEW"] } } } });
    if (input.consent !== true) throw new Error("CONSENT_REQUIRED");
    if (await tx.collaborationExecution.count({ where: { ...scope, orchestrationPlanId: { not: null },
      OR: [{ status: { in: ["PENDING", "RUNNING"] } }, { activeSessionId: { not: null } }] } }))
      throw new Error("ORCHESTRATION_ACTIVE");
    const verifier = await tx.collaborationParticipant.findFirstOrThrow({ where: {
      ...scope, id: plan.verifierId, role: "VERIFIER", withdrawnAt: null, assignment: { enabled: true },
    } });
    let reviewId: string | undefined;
    let conflictId: string | undefined;
    let inputId: string;
    if (plan.mode === "SEMANTIC_REVIEW") {
      const responsible = await tx.collaborationParticipant.findFirstOrThrow({ where: { ...scope,
        id: plan.responsibleId ?? "", withdrawnAt: null, assignment: { enabled: true } } });
      inputId = plan.targetId;
      const original = await tx.collaborationEntry.findFirstOrThrow({ where: { ...scope, id: inputId, visibility: "SHARED",
        kind: { in: ["FINDING", "PROPOSAL", "DECISION", "PLAN", "ARTIFACT", "FINAL_RESULT"] } } });
      if (verifier.id === responsible.id || original.participantId === verifier.id
        || (original.participantId !== responsible.id && !(input.controlledOriginal && original.authorType === "USER")))
        throw new Error("REVIEW_NOT_INDEPENDENT");
      reviewId = (await tx.collaborationReview.create({ data: { ...scope, boardId: board.id, originalId: original.id } })).id;
    } else {
      const conflict = await tx.collaborationConflict.findFirstOrThrow({ where: { ...scope, id: plan.targetId, status: "OPEN" },
        include: { left: true, right: true } });
      if ([conflict.left.participantId, conflict.right.participantId].includes(verifier.id)) throw new Error("REVIEW_NOT_INDEPENDENT");
      conflictId = conflict.id;
      inputId = conflict.leftId;
    }
    const execution = await tx.collaborationExecution.create({ data: { ...scope, boardId: board.id, machineId: input.machineId,
      requestedById: input.userId, consentAt: new Date(), snapshot: plan, snapshotDigest: digest(plan) } });
    await tx.collaborationTurn.create({ data: { ...scope, executionId: execution.id, participantId: verifier.id,
      reviewId: reviewId ?? null, conflictId: conflictId ?? null, position: 0, round: 0, kind: "VERIFY", inputId } });
    return execution;
  });
}

export async function assertFeedbackTestDatabase(tx: Prisma.TransactionClient) {
  const [database] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (!database?.name.endsWith("_test")) throw new Error("FIXTURE_DATABASE_REQUIRED");
}
