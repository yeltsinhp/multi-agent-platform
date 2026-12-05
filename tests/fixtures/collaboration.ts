import type { getPrisma } from "@multi-agent-platform/database";

export async function cleanupCollaboration(db: ReturnType<typeof getPrisma>, workspaceIds: string[]) {
  const where = { workspaceId: { in: workspaceIds } };
  await db.collaborationEvidenceShare.deleteMany({ where });
  await db.collaborationTurn.deleteMany({ where });
  await db.collaborationReview.deleteMany({ where });
  await db.collaborationConflict.deleteMany({ where });
  await db.collaborationDecision.deleteMany({ where });
  await db.collaborationRecipient.deleteMany({ where });
  await db.collaborationEntry.deleteMany({ where });
  await db.collaborationExecution.deleteMany({ where });
  await db.orchestrationPlan.deleteMany({ where });
  await db.collaborationParticipant.deleteMany({ where });
  await db.collaborationBoard.deleteMany({ where });
  await db.collaborationProject.deleteMany({ where });
  await db.collaborationTask.deleteMany({ where });
}
