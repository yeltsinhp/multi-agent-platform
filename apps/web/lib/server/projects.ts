import {
  normalizeArchitectureTags,
  normalizeSlug,
  validateLocalPathSyntax,
} from "@multi-agent-platform/core/project-registration";
import { createPrismaClient, getPrisma } from "@multi-agent-platform/database";
import { isPrismaUniqueError, ServiceError } from "./errors.ts";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { projectInputSchema, projectUpdateSchema } from "./schemas.ts";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

function classification(
  architecture: string | null | undefined,
  tagsInput: readonly string[] | undefined,
) {
  const architectureTags = normalizeArchitectureTags(tagsInput ?? []);
  const declaredArchitecture = architecture?.trim() || null;
  return {
    declaredArchitecture,
    architectureTags,
    classificationMode:
      declaredArchitecture === null && architectureTags.length === 0
        ? "AUTO_DETECT" as const
        : "DECLARED" as const,
  };
}

export async function createProject(
  userId: string,
  input: unknown,
  database: DatabaseClient = getPrisma(),
) {
  const data = projectInputSchema.parse(input);
  const path = validateLocalPathSyntax(data.localPath);
  try {
    return await database.$transaction(async (transaction) => {
      await requireWorkspaceOwner(userId, data.workspaceId, transaction);
      return transaction.project.create({
        data: {
          workspaceId: data.workspaceId,
          name: data.name,
          slug: normalizeSlug(data.name),
          description: data.description ?? null,
          projectPurpose: data.projectPurpose ?? null,
          localPath: path.original,
          normalizedPath: path.normalized,
          lifecycleStage: data.lifecycleStage,
          ...classification(data.declaredArchitecture, data.architectureTags),
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new ServiceError(
        "CONFLICT",
        "Ya existe un proyecto con ese nombre normalizado o ruta en el Workspace",
        409,
      );
    }
    throw error;
  }
}

export async function listProjects(
  userId: string,
  workspaceId: string,
  options: {
    search?: string;
    status?: "ACTIVE" | "ARCHIVED";
    lifecycleStage?: "EXISTING" | "NEW" | "MIGRATING" | "UNKNOWN";
  } = {},
  database: DatabaseClient = getPrisma(),
) {
  await requireActiveMembership(userId, workspaceId, database);
  return database.project.findMany({
    where: {
      workspaceId,
      status: options.status ?? "ACTIVE",
      ...(options.lifecycleStage === undefined
        ? {}
        : { lifecycleStage: options.lifecycleStage }),
      ...(options.search === undefined || options.search === ""
        ? {}
        : {
            OR: [
              { name: { contains: options.search, mode: "insensitive" as const } },
              { description: { contains: options.search, mode: "insensitive" as const } },
              { declaredArchitecture: { contains: options.search, mode: "insensitive" as const } },
            ],
          }),
    },
    include: { workspace: { select: { id: true, name: true } } },
    orderBy: { name: "asc" },
    take: 100,
  });
}

export async function getProject(
  userId: string,
  workspaceId: string,
  projectId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireActiveMembership(userId, workspaceId, database);
  const project = await database.project.findFirst({
    where: { id: projectId, workspaceId },
    include: { workspace: { select: { id: true, name: true } } },
  });
  if (project === null) {
    throw new ServiceError("NOT_FOUND", "Proyecto no disponible", 404);
  }
  return project;
}

export async function updateProject(
  userId: string,
  workspaceId: string,
  projectId: string,
  input: unknown,
  database: DatabaseClient = getPrisma(),
) {
  const data = projectUpdateSchema.parse(input);
  try {
    await database.$transaction(async (transaction) => {
      await requireWorkspaceOwner(userId, workspaceId, transaction);
      const current = await transaction.project.findFirst({
        where: { id: projectId, workspaceId },
      });
      if (current === null) {
        throw new ServiceError("NOT_FOUND", "Proyecto no disponible", 404);
      }
      if (current.status !== "ACTIVE") {
        throw new ServiceError("INACTIVE", "El proyecto está archivado", 409);
      }
      const path = data.localPath === undefined
        ? undefined
        : validateLocalPathSyntax(data.localPath);
      const nextClassification =
        data.declaredArchitecture === undefined && data.architectureTags === undefined
          ? {}
          : classification(
              data.declaredArchitecture === undefined
                ? current.declaredArchitecture
                : data.declaredArchitecture,
              data.architectureTags === undefined
                ? current.architectureTags
                : data.architectureTags,
            );
      await transaction.project.update({
        where: { id: projectId },
        data: {
          ...(data.name === undefined
            ? {}
            : { name: data.name, slug: normalizeSlug(data.name) }),
          ...(data.description === undefined ? {} : { description: data.description }),
          ...(data.projectPurpose === undefined
            ? {}
            : { projectPurpose: data.projectPurpose }),
          ...(path === undefined
            ? {}
            : { localPath: path.original, normalizedPath: path.normalized }),
          ...(data.lifecycleStage === undefined
            ? {}
            : { lifecycleStage: data.lifecycleStage }),
          ...nextClassification,
        },
      });
      if (path !== undefined && path.original !== current.localPath) {
        await transaction.project.update({
          where: { id: projectId, workspaceId },
          data: { pathVerificationStatus: "NOT_VERIFIED", analysisStatus: "OUTDATED" },
        });
        const revokedAt = new Date();
        await transaction.projectAccessGrant.updateMany({
          where: {
            projectId,
            status: { in: ["ACTIVE", "REQUESTED"] },
          },
          data: { status: "INVALIDATED", revokedAt },
        });
        await transaction.projectLocation.updateMany({
          where: { projectId },
          data: {
            registeredPath: path.original,
            status: "NOT_VERIFIED",
            canonicalPath: null,
            verificationDigest: null,
            verifiedAt: null,
            failureReason: null,
          },
        });
        await transaction.projectAnalysis.updateMany({
          where: {
            projectId,
            status: { in: ["PENDING", "RUNNING"] },
          },
          data: {
            status: "BLOCKED",
            completedAt: revokedAt,
            errorCode: "LOCATION_CHANGED",
            errorMessage: "La ruta cambió y requiere nueva autorización",
          },
        });
      }
    }, { isolationLevel: "Serializable" });
    return getProject(userId, workspaceId, projectId, database);
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new ServiceError(
        "CONFLICT",
        "Ya existe un proyecto con ese nombre normalizado o ruta en el Workspace",
        409,
      );
    }
    throw error;
  }
}

export async function archiveProject(
  userId: string,
  workspaceId: string,
  projectId: string,
  database: DatabaseClient = getPrisma(),
) {
  return database.$transaction(async (transaction) => {
    await requireWorkspaceOwner(userId, workspaceId, transaction);
    const archivedAt = new Date();
    const result = await transaction.project.updateMany({
      where: { id: projectId, workspaceId, status: "ACTIVE" },
      data: { status: "ARCHIVED", archivedAt },
    });
    if (result.count !== 1) {
      throw new ServiceError("NOT_FOUND", "Proyecto activo no disponible", 404);
    }
    await transaction.projectAccessGrant.updateMany({
      where: { projectId, status: { in: ["ACTIVE", "REQUESTED"] } },
      data: { status: "INVALIDATED", revokedAt: archivedAt },
    });
    await transaction.projectAnalysis.updateMany({
      where: { projectId, status: { in: ["PENDING", "RUNNING"] } },
      data: {
        status: "BLOCKED",
        completedAt: archivedAt,
        errorCode: "PROJECT_ARCHIVED",
        errorMessage: "El proyecto fue archivado",
      },
    });
    return { id: projectId, status: "ARCHIVED" as const, archivedAt };
  }, { isolationLevel: "Serializable" });
}
