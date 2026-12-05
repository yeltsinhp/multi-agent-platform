import { z } from "zod";

const checkpointItem = z.object({ turn: z.number().int().nonnegative(), entryId: z.string(),
  participantId: z.string().optional(), versionId: z.string().optional(), sessionId: z.string().optional(),
  effective: z.json().optional(), contextDigest: z.string().optional() });
const checkpointSchema = z.array(checkpointItem);
type Execution = { id: string; checkpoint: unknown };
type AcceptedEntry = { id: string; executionId: string | null; participantId: string | null;
  sessionId: string | null; kind: string; createdAt: Date };
type Participant = { id: string; projectId: string; snapshot: unknown };

export function readHistoricalTurns(execution: Execution, entries: readonly AcceptedEntry[], participants: readonly Participant[]) {
  const parsed = checkpointSchema.safeParse(execution.checkpoint);
  if (!parsed.success) return { turns: [], recoverable: false, reason: "HISTORICAL_CHECKPOINT_INVALID" };
  let verified = true;
  const turns = parsed.data.map((checkpoint, index) => {
    const entry = entries.find(({ id, executionId }) => id === checkpoint.entryId && executionId === execution.id);
    const participant = participants.find(({ id }) => id === entry?.participantId && id === checkpoint.participantId);
    const pin = z.object({ versionId: z.string() }).safeParse(participant?.snapshot);
    const accepted = checkpoint.turn === index && entry && participant && checkpoint.sessionId
      && entry.sessionId === checkpoint.sessionId && pin.success && pin.data.versionId === checkpoint.versionId;
    if (!accepted) verified = false;
    return {
      id: `${execution.id}:checkpoint:${index}`, executionId: execution.id, participantId: participant?.id ?? null,
      projectId: participant?.projectId ?? null, versionId: pin.data?.versionId ?? null,
      kind: entry?.kind ?? "UNKNOWN", status: accepted ? "COMPLETED" : "UNKNOWN", source: "HISTORICAL_CHECKPOINT",
      schemaVersion: 1, dependencyId: null, attempt: null, round: null, sessionId: accepted ? entry.sessionId : null,
      model: accepted ? checkpoint.effective ?? null : null, inputId: null, resultId: entry?.id ?? null,
      checkpoint: { position: checkpoint.turn, contextDigest: checkpoint.contextDigest ?? null },
      startedAt: null, completedAt: entry?.createdAt ?? null, reviewId: null, conflictId: null, errorCode: null, interruption: null,
    };
  });
  return { turns, recoverable: verified, reason: verified ? null : "HISTORICAL_CHECKPOINT_INCOMPLETE" };
}

export function nativeTurn<T extends { participantId: string; contextDigest?: string | null }>(turn: T, participants: readonly Participant[]) {
  const participant = participants.find(({ id }) => id === turn.participantId);
  return { ...turn, projectId: participant?.projectId ?? null,
    versionId: z.object({ versionId: z.string() }).safeParse(participant?.snapshot).data?.versionId ?? null,
    source: "NATIVE", schemaVersion: 2, checkpoint: { contextDigest: turn.contextDigest ?? null } };
}

export function turnReadiness(input: { status: string; dependencyId: string | null; dependencyStatus?: string | null;
  decisionBlocked?: boolean; participantWithdrawn?: boolean }) {
  if (input.status !== "PENDING") return "NOT_PENDING";
  if (input.participantWithdrawn) return "PARTICIPANT_REVOKED";
  if (input.dependencyId && input.dependencyStatus !== "COMPLETED") return "DEPENDENCY_UNAVAILABLE";
  if (input.decisionBlocked) return "UNRESOLVED_DECISION";
  return "READY";
}
