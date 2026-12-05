import { getPrisma, type createPrismaClient } from "@multi-agent-platform/database";
import { z } from "zod";
import { isPrismaUniqueError, ServiceError } from "./errors.ts";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { modelName, modelReference, recoveryModelAvailable } from "./provider-models.ts";

type DatabaseClient = ReturnType<typeof createPrismaClient>;
const requestSchema = z.object({
  workspaceId: z.string().min(1).max(100),
  projectId: z.string().min(1).max(100),
  requestAiProcessing: z.boolean().default(false),
}).strict();
const startSchema = z.object({
  workspaceId: z.string().min(1).max(100),
  projectId: z.string().min(1).max(100),
  mode: z.enum(["LOCAL_INVENTORY", "INTELLIGENT"]),
}).strict();

async function requireActiveProject(
  userId: string,
  workspaceId: string,
  projectId: string,
  database: DatabaseClient,
) {
  await requireActiveMembership(userId, workspaceId, database);
  const project = await database.project.findFirst({
    where: { id: projectId, workspaceId },
  });
  if (project === null) throw new ServiceError("NOT_FOUND", "Proyecto no disponible", 404);
  if (project.status !== "ACTIVE") {
    throw new ServiceError("INACTIVE", "El proyecto está archivado", 409);
  }
  return project;
}

export async function getProjectAccess(
  userId: string,
  workspaceId: string,
  projectId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireActiveMembership(userId, workspaceId, database);
  const project = await database.project.findFirst({
    where: { id: projectId, workspaceId }, select: { localPath: true, status: true },
  });
  if (project === null) throw new ServiceError("NOT_FOUND", "Proyecto no disponible", 404);
  if (project.status !== "ACTIVE") return null;
  const location = await database.projectLocation.findFirst({
    where: { workspaceId, projectId, registeredPath: project.localPath, machine: { status: "ACTIVE" } },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      status: true,
      failureReason: true,
      machine: { select: { id: true, name: true, platform: true, status: true, lastSeenAt: true } },
      grants: {
        where: { workspaceId, projectId },
        select: { status: true, authorizedAt: true, allowAiProcessing: true, scopes: true },
        orderBy: { requestedAt: "desc" },
        take: 1,
      },
    },
  });
  return location;
}

export async function requestProjectAccess(
  userId: string,
  input: unknown,
  database: DatabaseClient = getPrisma(),
) {
  const data = requestSchema.parse(input);
  await requireWorkspaceOwner(userId, data.workspaceId, database);
  const project = await requireActiveProject(
    userId,
    data.workspaceId,
    data.projectId,
    database,
  );
  const machine = await database.localMachine.findFirst({
    where: { status: "ACTIVE" },
    orderBy: { lastSeenAt: "desc" },
  });
  if (machine === null) {
    throw new ServiceError(
      "CONFLICT",
      "Primero registra la identidad local con npm run machine:register",
      409,
    );
  }
  return database.$transaction(async (transaction) => {
    await requireWorkspaceOwner(userId, data.workspaceId, transaction);
    if (await transaction.project.count({
      where: { id: project.id, workspaceId: project.workspaceId, status: "ACTIVE", localPath: project.localPath },
    }) !== 1) throw new ServiceError("CONFLICT", "La ubicación cambió durante la solicitud", 409);
    const location = await transaction.projectLocation.upsert({
      where: {
        projectId_machineId: { projectId: project.id, machineId: machine.id },
      },
      create: {
        workspaceId: project.workspaceId,
        projectId: project.id,
        machineId: machine.id,
        registeredPath: project.localPath,
        platform: machine.platform,
      },
      update: {
        registeredPath: project.localPath,
      },
    });
    await transaction.projectAccessGrant.updateMany({
      where: {
        projectId: project.id,
        status: "REQUESTED",
      },
      data: { status: "INVALIDATED", revokedAt: new Date() },
    });
    return transaction.projectAccessGrant.create({
      data: {
        workspaceId: project.workspaceId,
        projectId: project.id,
        locationId: location.id,
        requestedById: userId,
        scopes: [
          "VERIFY_LOCATION",
          "INVENTORY_FILES",
          "READ_ALLOWED_FILES",
          "ANALYZE_ALLOWED_INFORMATION",
          ...(data.requestAiProcessing ? ["TRANSMIT_SANITIZED_EVIDENCE" as const] : []),
        ],
        allowAiProcessing: false,
      },
    });
  }, { isolationLevel: "Serializable" });
}

export async function revokeProjectAccess(
  userId: string,
  workspaceId: string,
  projectId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireWorkspaceOwner(userId, workspaceId, database);
  await requireActiveProject(userId, workspaceId, projectId, database);
  const now = new Date();
  const result = await database.projectAccessGrant.updateMany({
    where: {
      workspaceId,
      projectId,
      status: { in: ["REQUESTED", "ACTIVE"] },
    },
    data: { status: "REVOKED", revokedAt: now },
  });
  return { revoked: result.count };
}

export async function startProjectAnalysis(
  userId: string,
  input: unknown,
  database: DatabaseClient = getPrisma(),
) {
  const data = startSchema.parse(input);
  await requireWorkspaceOwner(userId, data.workspaceId, database);
  const project = await requireActiveProject(
    userId,
    data.workspaceId,
    data.projectId,
    database,
  );
  return database.$transaction(async (transaction) => {
    await requireWorkspaceOwner(userId, data.workspaceId, transaction);
    if (await transaction.projectAnalysis.count({
      where: { workspaceId: data.workspaceId, projectId: data.projectId, activeSessionId: { not: null } },
    }) > 0) {
      throw new ServiceError("CONFLICT", "Queda una sesión anterior sin reconciliar", 409);
    }
    const grant = await transaction.projectAccessGrant.findFirst({
      where: {
        workspaceId: data.workspaceId,
        projectId: data.projectId,
        status: "ACTIVE",
        requestedById: userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        location: {
          status: "VERIFIED",
          registeredPath: project.localPath,
          machine: { status: "ACTIVE" },
        },
      },
      include: { location: { include: { machine: true } } },
      orderBy: { authorizedAt: "desc" },
    });
    if (grant === null) {
      throw new ServiceError("FORBIDDEN", "La ubicación no tiene autorización local activa", 403);
    }
    if (data.mode === "INTELLIGENT" && grant.location.machine.providerPauseCode !== null) {
      throw new ServiceError("CONFLICT", "Motor pausado; requiere recuperación local autorizada", 409);
    }
    if (
      data.mode === "INTELLIGENT"
      && (
        !grant.allowAiProcessing
        || !grant.scopes.includes("TRANSMIT_SANITIZED_EVIDENCE")
      )
    ) {
      throw new ServiceError(
        "FORBIDDEN",
        "El análisis inteligente requiere consentimiento local para transmitir evidencias sanitizadas",
        403,
      );
    }
    const latest = await transaction.projectAnalysis.findFirst({
      where: { projectId: project.id },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const analysis = await transaction.projectAnalysis.create({
      data: {
        workspaceId: project.workspaceId,
        projectId: project.id,
        locationId: grant.locationId,
        accessGrantId: grant.id,
        requestedById: userId,
        version: (latest?.version ?? 0) + 1,
        mode: data.mode,
        limitations: [],
        checkpoint: { completedStages: [], pendingStage: "VALIDATING" },
        events: {
          create: {
            sequence: 1,
            type: "analysis.queued",
            actor: "web",
            detail: { mode: data.mode },
          },
        },
      },
    });
    await transaction.project.update({
      where: { id: project.id },
      data: { analysisStatus: "QUEUED" },
    });
    return { id: analysis.id, status: analysis.status, version: analysis.version };
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (isPrismaUniqueError(error) || (typeof error === "object" && error !== null
      && "code" in error && error.code === "P2034")) {
      throw new ServiceError("CONFLICT", "Ya existe un análisis activo o concurrente", 409);
    }
    throw error;
  });
}

export async function listProjectAnalyses(
  userId: string,
  workspaceId: string,
  projectId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireActiveMembership(userId, workspaceId, database);
  if (await database.project.count({ where: { id: projectId, workspaceId } }) === 0) {
    throw new ServiceError("NOT_FOUND", "Proyecto no disponible", 404);
  }
  return database.projectAnalysis.findMany({
    where: { workspaceId, projectId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      mode: true,
      status: true,
      stage: true,
      verificationStatus: true,
      limitations: true,
      createdAt: true,
      startedAt: true,
      completedAt: true,
      errorCode: true,
      errorMessage: true,
    },
  });
}

export async function getProjectAnalysis(
  userId: string,
  workspaceId: string,
  projectId: string,
  analysisId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireActiveMembership(userId, workspaceId, database);
  const analysis = await database.projectAnalysis.findFirst({
    where: { id: analysisId, workspaceId, projectId },
    select: {
      id: true, version: true, mode: true, status: true, stage: true,
      verificationStatus: true, inventoryFingerprint: true, report: true,
      modelRequestCount: true, errorCode: true, errorMessage: true, limitations: true,
      startedAt: true, completedAt: true, createdAt: true,
      events: { orderBy: { sequence: "asc" } },
      evidences: true,
      findings: true,
      sessions: { select: { role: true } },
      agentRecommendations: true,
      skillRecommendations: true,
    },
  });
  if (analysis === null) throw new ServiceError("NOT_FOUND", "Análisis no disponible", 404);
  return analysis;
}

export async function cancelProjectAnalysis(
  userId: string,
  workspaceId: string,
  projectId: string,
  analysisId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireWorkspaceOwner(userId, workspaceId, database);
  const now = new Date();
  const pending = await database.projectAnalysis.updateMany({
    where: { id: analysisId, workspaceId, projectId, status: "PENDING" },
    data: {
      status: "CANCELLED",
      cancelRequestedAt: now,
      completedAt: now,
      errorCode: "CANCELLED_BY_USER",
      errorMessage: "Cancelado antes de iniciar",
    },
  });
  if (pending.count === 1) return { status: "CANCELLED" as const };
  const running = await database.projectAnalysis.updateMany({
    where: { id: analysisId, workspaceId, projectId, status: "RUNNING", cancelRequestedAt: null },
    data: { cancelRequestedAt: now },
  });
  if (running.count !== 1) {
    const existing = await database.projectAnalysis.findFirst({
      where: { id: analysisId, workspaceId, projectId },
      select: { status: true, cancelRequestedAt: true },
    });
    if (existing === null) throw new ServiceError("NOT_FOUND", "Análisis no disponible", 404);
    if (existing.status === "CANCELLED") return { status: "CANCELLED" as const };
    if (existing.status === "RUNNING" && existing.cancelRequestedAt !== null) {
      return { status: "CANCELLATION_REQUESTED" as const };
    }
    throw new ServiceError("CONFLICT", "El análisis ya está en estado terminal", 409);
  }
  return { status: "CANCELLATION_REQUESTED" as const };
}

export async function resumeBlockedAnalysis(
  userId: string, workspaceId: string, projectId: string, analysisId: string,
  database: DatabaseClient = getPrisma(),
) {
  try {
    return await database.$transaction(async (transaction) => {
      await requireWorkspaceOwner(userId, workspaceId, transaction);
      const analysis = await transaction.projectAnalysis.findFirst({
        where: { id: analysisId, workspaceId, projectId, requestedById: userId },
        include: { project: true, accessGrant: true, location: { include: { machine: { include: { providerObservation: true } } } } },
      });
      if (analysis === null) throw new ServiceError("NOT_FOUND", "Análisis no disponible", 404);
      const { location, accessGrant } = analysis;
      const lastRequest = await transaction.projectAnalysisEvent.findFirst({ where: { analysisId, type: "model.requested" },
        orderBy: { sequence: "desc" }, select: { detail: true } });
      const resolved = modelReference.safeParse((lastRequest?.detail as { model?: unknown } | null)?.model).data;
      const pinned = modelName(resolved);
      if (analysis.status !== "BLOCKED" || !["OPENCODE_AUTH", "OPENCODE_RATE_LIMIT",
        "OPENCODE_USAGE_LIMIT", "ENGINE_PAUSED", "ENGINE_NOT_AVAILABLE", "MODEL_CATALOG_UNAVAILABLE",
        "MODEL_INVALID", "MODEL_UNAVAILABLE", "MODEL_DEFAULT_UNAVAILABLE", "MODEL_PROVIDER_NOT_AUTHORIZED"].includes(analysis.errorCode ?? "")
        || analysis.mode !== "INTELLIGENT" || analysis.activeSessionId !== null || analysis.cancelRequestedAt
        || analysis.attempt >= 3 || analysis.modelRequestCount >= 5
        || analysis.project.status !== "ACTIVE" || location.registeredPath !== analysis.project.localPath
        || location.machine.status !== "ACTIVE" || location.machine.providerPauseCode !== null
        || location.status !== "VERIFIED" || accessGrant.status !== "ACTIVE"
        || !accessGrant.allowAiProcessing || !accessGrant.scopes.includes("TRANSMIT_SANITIZED_EVIDENCE")
        || (accessGrant.expiresAt !== null && accessGrant.expiresAt <= new Date())) {
        throw new ServiceError("CONFLICT", "El análisis no se puede reanudar; revise OpenCode y el permiso local", 409);
      }
      if (pinned && !recoveryModelAvailable(location.machine.providerObservation, pinned))
        throw new ServiceError("CONFLICT", "El modelo fijado no está disponible en un diagnóstico vigente", 409);
      await transaction.projectAnalysis.update({
        where: { id: analysis.id },
        data: { status: "PENDING", completedAt: null, errorCode: null, errorMessage: null },
      });
      if (pinned) {
        const sequence = (await transaction.projectAnalysisEvent.aggregate({ where: { analysisId }, _max: { sequence: true } }))._max.sequence ?? 0;
        await transaction.projectAnalysisEvent.create({ data: { analysisId, sequence: sequence + 1, type: "model.recovery_authorized",
          actor: "owner", detail: { model: pinned } } });
      }
      return { id: analysis.id, status: "PENDING" as const };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (isPrismaUniqueError(error) || (typeof error === "object" && error !== null
      && "code" in error && error.code === "P2034")) {
      throw new ServiceError("CONFLICT", "Ya existe un análisis activo o concurrente", 409);
    }
    throw error;
  }
}

export async function confirmDetectedClassification(
  userId: string,
  workspaceId: string,
  projectId: string,
  analysisId: string,
  database: DatabaseClient = getPrisma(),
) {
  await requireWorkspaceOwner(userId, workspaceId, database);
  const analysis = await getProjectAnalysis(
    userId,
    workspaceId,
    projectId,
    analysisId,
    database,
  );
  if (!["COMPLETED", "PARTIAL"].includes(analysis.status)) {
    throw new ServiceError("CONFLICT", "El análisis todavía no tiene resultados revisables", 409);
  }
  const report = analysis.report as {
    detectedClassification?: { architecture?: string | null; tags?: string[] };
  } | null;
  const classification = report?.detectedClassification;
  if (classification === undefined) {
    throw new ServiceError("CONFLICT", "El análisis no produjo una clasificación detectable", 409);
  }
  return database.projectClassificationConfirmation.upsert({
    where: { projectId_analysisId: { projectId, analysisId } },
    create: {
      workspaceId,
      projectId,
      analysisId,
      confirmedById: userId,
      detectedArchitecture: classification.architecture ?? null,
      detectedTags: classification.tags ?? [],
    },
    update: {
      confirmedById: userId,
      detectedArchitecture: classification.architecture ?? null,
      detectedTags: classification.tags ?? [],
      confirmedAt: new Date(),
    },
  });
}
