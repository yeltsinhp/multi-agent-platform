import { createPrismaClient, getPrisma } from "@multi-agent-platform/database";
import { ServiceError } from "./errors.ts";
import { requireActiveMembership } from "./memberships.ts";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

export async function getActiveWorkspace(
  userId: string,
  database: DatabaseClient = getPrisma(),
) {
  const preference = await database.workspacePreference.findUnique({
    where: { userId },
  });
  if (preference?.activeWorkspaceId === null || preference === null) return null;
  try {
    const membership = await requireActiveMembership(
      userId,
      preference.activeWorkspaceId,
      database,
    );
    return {
      ...membership.workspace,
      role: membership.role,
    };
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    await database.workspacePreference.updateMany({
      where: { userId, activeWorkspaceId: preference.activeWorkspaceId },
      data: { activeWorkspaceId: null },
    });
    return null;
  }
}

export async function setActiveWorkspace(
  userId: string,
  workspaceId: string,
  database: DatabaseClient = getPrisma(),
) {
  return database.$transaction(async (transaction) => {
    const membership = await requireActiveMembership(userId, workspaceId, transaction);
    await transaction.workspacePreference.upsert({
      where: { userId },
      create: { userId, activeWorkspaceId: workspaceId },
      update: { activeWorkspaceId: workspaceId },
    });
    return { ...membership.workspace, role: membership.role };
  }, { isolationLevel: "Serializable" });
}

export async function invalidateWorkspaceContext(
  userId: string,
  database: DatabaseClient = getPrisma(),
) {
  await database.workspacePreference.upsert({
    where: { userId },
    create: { userId, activeWorkspaceId: null },
    update: { activeWorkspaceId: null },
  });
}
