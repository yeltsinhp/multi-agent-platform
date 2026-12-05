import { normalizeSlug } from "@multi-agent-platform/core/project-registration";
import { createPrismaClient, getPrisma } from "@multi-agent-platform/database";
import { ServiceError } from "./errors.ts";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { workspaceInputSchema, workspaceUpdateSchema } from "./schemas.ts";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

export async function createWorkspace(
  userId: string,
  input: unknown,
  database: DatabaseClient = getPrisma(),
) {
  const data = workspaceInputSchema.parse(input);
  return database.$transaction(async (transaction) => {
    const workspace = await transaction.workspace.create({
      data: {
        name: data.name,
        slug: normalizeSlug(data.name),
        description: data.description ?? null,
        category: data.category?.toUpperCase() ?? null,
      },
    });
    await transaction.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId, role: "OWNER" },
    });
    await transaction.workspacePreference.upsert({
      where: { userId },
      create: { userId, activeWorkspaceId: workspace.id },
      update: { activeWorkspaceId: workspace.id },
    });
    return workspace;
  }, { isolationLevel: "Serializable" });
}

export async function listWorkspaces(
  userId: string,
  options: { search?: string; status?: "ACTIVE" | "ARCHIVED" } = {},
  database: DatabaseClient = getPrisma(),
) {
  return database.workspaceMembership.findMany({
    where: {
      userId,
      status: "ACTIVE",
      workspace: {
        status: options.status ?? "ACTIVE",
        ...(options.search === undefined || options.search === ""
          ? {}
          : {
              OR: [
                { name: { contains: options.search, mode: "insensitive" as const } },
                { description: { contains: options.search, mode: "insensitive" as const } },
              ],
            }),
      },
    },
    include: {
      workspace: {
        include: {
          _count: { select: { projects: { where: { status: "ACTIVE" } } } },
        },
      },
    },
    orderBy: { workspace: { name: "asc" } },
  });
}

export async function getWorkspace(
  userId: string,
  workspaceId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireActiveMembership(userId, workspaceId, database);
  const workspace = await database.workspace.findUnique({
    where: { id: workspaceId },
    include: {
      _count: { select: { projects: true, memberships: true } },
    },
  });
  if (workspace === null) {
    throw new ServiceError("NOT_FOUND", "Workspace no disponible", 404);
  }
  return workspace;
}

export async function updateWorkspace(
  userId: string,
  workspaceId: string,
  input: unknown,
  database: DatabaseClient = getPrisma(),
) {
  const data = workspaceUpdateSchema.parse(input);
  await database.$transaction(async (transaction) => {
    await requireWorkspaceOwner(userId, workspaceId, transaction);
    const result = await transaction.workspace.updateMany({
      where: { id: workspaceId, status: "ACTIVE" },
      data: {
        ...(data.name === undefined
          ? {}
          : { name: data.name, slug: normalizeSlug(data.name) }),
        ...(data.description === undefined ? {} : { description: data.description }),
        ...(data.category === undefined
          ? {}
          : { category: data.category?.toUpperCase() ?? null }),
      },
    });
    if (result.count !== 1) {
      throw new ServiceError("INACTIVE", "El Workspace ya no está activo", 409);
    }
  }, { isolationLevel: "Serializable" });
  return getWorkspace(userId, workspaceId, database);
}

export async function archiveWorkspace(
  userId: string,
  workspaceId: string,
  database: DatabaseClient = getPrisma(),
) {
  return database.$transaction(async (transaction) => {
    await requireWorkspaceOwner(userId, workspaceId, transaction);
    const archivedAt = new Date();
    const result = await transaction.workspace.updateMany({
      where: { id: workspaceId, status: "ACTIVE" },
      data: { status: "ARCHIVED", archivedAt },
    });
    if (result.count !== 1) {
      throw new ServiceError("INACTIVE", "El Workspace ya no está activo", 409);
    }
    await transaction.workspacePreference.updateMany({
      where: { activeWorkspaceId: workspaceId },
      data: { activeWorkspaceId: null },
    });
    await transaction.projectAccessGrant.updateMany({
      where: { workspaceId, status: { in: ["ACTIVE", "REQUESTED"] } },
      data: { status: "INVALIDATED", revokedAt: archivedAt },
    });
    await transaction.projectAnalysis.updateMany({
      where: { workspaceId, status: { in: ["PENDING", "RUNNING"] } },
      data: {
        status: "BLOCKED",
        completedAt: archivedAt,
        errorCode: "WORKSPACE_ARCHIVED",
        errorMessage: "El Workspace fue archivado",
      },
    });
    return { id: workspaceId, status: "ARCHIVED" as const, archivedAt };
  }, { isolationLevel: "Serializable" });
}
