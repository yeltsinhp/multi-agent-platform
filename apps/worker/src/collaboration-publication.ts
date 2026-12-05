import type { Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { assertAnalyzerFixturePath, hasSensitivePattern } from "@multi-agent-platform/project-analyzer";
import { z } from "zod";
import { decisionChoice, recordExclusiveProposal } from "../../web/lib/server/collaboration-decisions.ts";
import { evidencePin, readCollaborationEvidence } from "../../web/lib/server/collaboration-evidence.ts";
import { assertFeedbackTestDatabase } from "../../web/lib/server/collaboration-feedback.ts";

const proposal = z.object({ title: z.string().trim().min(1).max(180), content: z.string().trim().min(1).max(850),
  decision: decisionChoice }).strict();
const pinSchema = z.object({ versionId: z.string(), definitionId: z.string(), digest: z.string(),
  manifestDigest: z.string(), effectivePermissions: z.tuple([]) });
const contextSchema = z.object({ evidence: z.array(evidencePin).min(1).max(8) });
const modelSchema = z.object({ id: z.string(), providerID: z.string() });

// Frontera interna del coordinador. El llamador abre la transacción; esta
// operación no crea turnos, no invoca un motor y no es un comando HTTP.
export async function acceptProposalTurn(tx: Prisma.TransactionClient, claim: {
  executionId: string; taskId: string; workspaceId: string; turnId: string; leaseToken: string;
}, result: { sessionId: string; model?: { id: string; providerID: string }; text: string }) {
  const payload = proposal.parse(JSON.parse(result.text));
  if (hasSensitivePattern(JSON.stringify(payload))) throw new Error("CONTEXT_REJECTED");
  await assertFeedbackTestDatabase(tx);
  const { workspaceId, taskId, executionId, turnId, leaseToken } = claim;
  await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${taskId} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
  const turn = await tx.collaborationTurn.findFirst({ where: { id: turnId, workspaceId, taskId, executionId, kind: "PROPOSE" },
    include: { execution: true, participant: { include: { manifest: true } }, input: true, dependency: true, result: true } });
  if (!turn) throw new Error("TURN_NOT_AUTHORIZED");
  const model = modelSchema.safeParse(turn.model);
  if (!model.success || turn.sessionId !== result.sessionId || model.data.id !== result.model?.id
    || model.data.providerID !== result.model.providerID) throw new Error("TURN_RESULT_IDENTITY");
  const { execution, participant } = turn;
  const scope = { workspaceId, taskId, boardId: execution.boardId };
  const pin = pinSchema.parse(participant.snapshot);
  await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${workspaceId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "workspaceMembership" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${execution.requestedById} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "project" WHERE id = ${participant.projectId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "specialistAssignment" WHERE id = ${participant.assignmentId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "specialistDefinition" WHERE id = ${pin.definitionId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "collaborationExecution" WHERE id = ${executionId} FOR UPDATE`;
  const live = await tx.collaborationExecution.findFirst({ where: { id: executionId, workspaceId, taskId, leaseToken,
    status: "RUNNING", leaseExpiresAt: { gt: new Date() }, cancelRequestedAt: null, consentRevokedAt: null,
    machine: { status: "ACTIVE", providerPauseCode: null },
    board: { closedAt: null, task: { status: { in: ["READY", "IN_REVIEW"] }, workspace: { status: "ACTIVE" } } } } });
  if (!live) throw new Error("LEASE_OR_CANCEL");
  const authorized = await tx.collaborationParticipant.count({ where: { id: participant.id, workspaceId, taskId, withdrawnAt: null,
    assignment: { enabled: true, definitionId: pin.definitionId, project: { status: "ACTIVE" } } } });
  const version = await tx.specialistVersion.count({ where: { id: pin.versionId, definitionId: pin.definitionId,
    digest: pin.digest, published: true, definition: { status: "ACTIVE" } } });
  if (!authorized || !version || digest(participant.manifest.document) !== pin.manifestDigest
    || !await tx.workspaceMembership.count({ where: { workspaceId, userId: execution.requestedById, status: "ACTIVE", role: "OWNER" } }))
    throw new Error("PARTICIPANT_NOT_AUTHORIZED");
  const requestDigest = digest(payload);
  if (turn.status === "COMPLETED" && turn.result) {
    if (turn.result.requestDigest !== requestDigest) throw new Error("TURN_RESULT_CHANGED");
    return turn.result;
  }
  if (turn.status !== "RUNNING" || turn.leaseToken !== leaseToken || !turn.sessionId
    || (turn.dependencyId && turn.dependency?.status !== "COMPLETED")) throw new Error("TURN_NOT_AUTHORIZED");
  if (turn.input.visibility !== "SHARED" || turn.contextDigest !== digest(turn.context)) throw new Error("CONTEXT_REJECTED");
  const refs = contextSchema.parse(turn.context).evidence;
  // Este resultado compartido solo cita evidencia propia; el flujo de
  // revisión multiproyecto tiene su autorización específica de referencias.
  const evidence = [];
  for (const ref of refs) {
    const row = await readCollaborationEvidence(tx, { workspaceId, taskId }, ref, participant, execution.machineId, true, assertAnalyzerFixturePath);
    if (row.projectId !== participant.projectId) throw new Error("CONTEXT_REJECTED");
    evidence.push({ type: "PROJECT_EVIDENCE", id: row.id, digest: row.digest, projectId: row.projectId });
  }
  if (!live.leaseExpiresAt || live.leaseExpiresAt <= new Date()) throw new Error("LEASE_OR_CANCEL");
  const board = await tx.collaborationBoard.update({ where: { id: scope.boardId }, data: { revision: { increment: 1 } } });
  if (board.revision > 500) throw new Error("BOARD_LIMIT");
  const entry = await tx.collaborationEntry.create({ data: { ...scope, executionId, participantId: participant.id,
    authorId: participant.id, authorType: "AGENT", kind: "PROPOSAL", visibility: "SHARED",
    requestKey: turn.id, requestDigest, correlationId: turn.input.correlationId, replyToId: turn.inputId,
    sequence: board.revision, sessionId: turn.sessionId, payload, evidence } });
  await recordExclusiveProposal(tx, scope, entry.id, payload.decision);
  await tx.collaborationTurn.update({ where: { id: turn.id }, data: { status: "COMPLETED", resultId: entry.id,
    completedAt: new Date(), leaseToken: null } });
  return entry;
}
