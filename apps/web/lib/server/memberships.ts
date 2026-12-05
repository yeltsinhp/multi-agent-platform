import { createPrismaClient, getPrisma } from "@multi-agent-platform/database";
import { ServiceError } from "./errors.ts";

export type DatabaseClient = ReturnType<typeof createPrismaClient>;
type QueryClient = DatabaseClient | Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0];

export const workspacePermissions = {
  OWNER: {
    read: true,
    editWorkspace: true,
    archiveWorkspace: true,
    createProject: true,
    editProject: true,
    archiveProject: true,
  },
  MEMBER: {
    read: true,
    editWorkspace: false,
    archiveWorkspace: false,
    createProject: false,
    editProject: false,
    archiveProject: false,
  },
} as const;

export type WorkspaceRole = keyof typeof workspacePermissions;

export function resolveWorkspacePermissions(role: WorkspaceRole) {
  return workspacePermissions[role];
}

export async function getMembership(
  userId: string,
  workspaceId: string,
  database: QueryClient = getPrisma(),
) {
  return database.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { workspace: true },
  });
}

export async function requireActiveMembership(
  userId: string,
  workspaceId: string,
  database: QueryClient = getPrisma(),
) {
  const membership = await getMembership(userId, workspaceId, database);
  if (membership === null) {
    throw new ServiceError("NOT_FOUND", "Workspace no disponible", 404);
  }
  if (membership.status !== "ACTIVE" || membership.workspace.status !== "ACTIVE") {
    throw new ServiceError("INACTIVE", "Workspace o membresía inactiva", 409);
  }
  return membership;
}

export async function requireWorkspaceOwner(
  userId: string,
  workspaceId: string,
  database: QueryClient = getPrisma(),
) {
  const membership = await requireActiveMembership(userId, workspaceId, database);
  if (membership.role !== "OWNER") {
    throw new ServiceError("FORBIDDEN", "La operación requiere rol OWNER", 403);
  }
  return membership;
}
