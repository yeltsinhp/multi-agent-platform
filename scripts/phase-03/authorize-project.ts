import { getPrisma } from "../../packages/database/src/index.ts";
import {
  assertAnalyzerFixturePath,
  createAuthorizationDigest,
  ensureLocalMachineIdentity,
  FileSystemSecurityError,
  verifyProjectRoot,
} from "../../packages/project-analyzer/src/index.ts";

function argument(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (value === undefined || value === "") throw new Error(`Falta ${name}`);
  return value;
}

const projectId = argument("--project");
const allowAiProcessing = process.argv.includes("--allow-ai");
const verifyOnly = process.argv.includes("--verify-only");
const identity = await ensureLocalMachineIdentity();
const database = getPrisma();
try {
  const project = await database.project.findFirst({
    where: { id: projectId, status: "ACTIVE", workspace: { status: "ACTIVE" } },
  });
  if (project === null) throw new Error("Proyecto activo no disponible");
  const machine = await database.localMachine.upsert({
    where: { id: identity.id },
    create: { id: identity.id, name: identity.name, platform: identity.platform },
    update: { lastSeenAt: new Date(), status: "ACTIVE" },
  });
  const pending = await database.projectAccessGrant.findFirst({
    where: {
      projectId, workspaceId: project.workspaceId, status: "REQUESTED",
      location: { machineId: machine.id, registeredPath: project.localPath },
      requestedBy: { workspaceMemberships: { some: {
        workspaceId: project.workspaceId, status: "ACTIVE", role: "OWNER",
      } } },
    },
    select: { id: true },
  });
  if (pending === null) throw new Error("No existe una solicitud OWNER vigente para esta máquina");
  let verified;
  try {
    assertAnalyzerFixturePath(project.localPath);
    verified = await verifyProjectRoot(project.localPath);
    assertAnalyzerFixturePath(verified.canonicalPath);
  } catch (error) {
    const status = error instanceof FileSystemSecurityError
      ? error.code === "ROOT_CHANGED" || error.code === "OUTSIDE_ROOT"
        || error.code === "SYMLINK_OR_REPARSE_POINT"
        ? "INVALID"
        : error.code
      : "INVALID";
    const allowedStatus = ["NOT_FOUND", "ACCESS_DENIED", "INVALID", "UNSUPPORTED"].includes(status)
      ? status as "NOT_FOUND" | "ACCESS_DENIED" | "INVALID" | "UNSUPPORTED"
      : "INVALID";
    await database.projectLocation.upsert({
      where: { projectId_machineId: { projectId, machineId: machine.id } },
      create: {
        workspaceId: project.workspaceId,
        projectId,
        machineId: machine.id,
        registeredPath: project.localPath,
        platform: machine.platform,
        status: allowedStatus,
        lastCheckedAt: new Date(),
        failureReason: error instanceof Error ? error.message : "Verificación fallida",
      },
      update: {
        status: allowedStatus,
        canonicalPath: null,
        verificationDigest: null,
        verifiedAt: null,
        lastCheckedAt: new Date(),
        failureReason: error instanceof Error ? error.message : "Verificación fallida",
      },
    });
    await database.project.update({
      where: { id: projectId },
      data: { pathVerificationStatus: allowedStatus },
    });
    throw error;
  }
  const now = new Date();
  await database.$transaction(async (transaction) => {
    const previous = await transaction.projectLocation.findUnique({
      where: { projectId_machineId: { projectId, machineId: machine.id } },
    });
    if (
      previous !== null
      && (
        previous.registeredPath !== project.localPath
        || previous.canonicalPath?.toLocaleLowerCase("en-US")
          !== verified.canonicalPath.toLocaleLowerCase("en-US")
        || previous.verificationDigest !== verified.verificationDigest
      )
    ) {
      await transaction.projectAccessGrant.updateMany({
        where: { locationId: previous.id, status: "ACTIVE" },
        data: { status: "INVALIDATED", revokedAt: now },
      });
    }
    const location = await transaction.projectLocation.upsert({
      where: { projectId_machineId: { projectId, machineId: machine.id } },
      create: {
        workspaceId: project.workspaceId,
        projectId,
        machineId: machine.id,
        registeredPath: project.localPath,
        canonicalPath: verified.canonicalPath,
        platform: verified.platform,
        status: "VERIFIED",
        verificationDigest: verified.verificationDigest,
        verifiedAt: now,
        lastCheckedAt: now,
      },
      update: {
        registeredPath: project.localPath,
        canonicalPath: verified.canonicalPath,
        platform: verified.platform,
        status: "VERIFIED",
        verificationDigest: verified.verificationDigest,
        verifiedAt: now,
        lastCheckedAt: now,
        failureReason: null,
      },
    });
    const requested = await transaction.projectAccessGrant.findFirst({
      where: {
        id: pending.id,
        projectId,
        workspaceId: project.workspaceId,
        locationId: location.id,
        status: "REQUESTED",
      },
      orderBy: { requestedAt: "desc" },
    });
    if (requested === null) {
      throw new Error("No existe una solicitud web pendiente para este proyecto");
    }
    const membership = await transaction.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId: project.workspaceId, userId: requested.requestedById } },
    });
    const current = await transaction.project.findFirst({
      where: { id: projectId, localPath: project.localPath, status: "ACTIVE", workspace: { status: "ACTIVE" } },
    });
    if (current === null || membership?.status !== "ACTIVE" || membership.role !== "OWNER") {
      throw new Error("La solicitud ya no está autorizada");
    }
    if (allowAiProcessing && !requested.scopes.includes("TRANSMIT_SANITIZED_EVIDENCE")) {
      throw new Error("La solicitud no incluye consentimiento para el proveedor");
    }
    await transaction.project.update({
      where: { id: projectId },
      data: { pathVerificationStatus: "VERIFIED" },
    });
    if (verifyOnly) return;
    const scopes = [
      "VERIFY_LOCATION",
      "INVENTORY_FILES",
      "READ_ALLOWED_FILES",
      "ANALYZE_ALLOWED_INFORMATION",
      ...(allowAiProcessing ? ["TRANSMIT_SANITIZED_EVIDENCE"] as const : []),
    ] as const;
    const authorizationDigest = createAuthorizationDigest({
      grantId: requested.id,
      machineId: machine.id,
      canonicalPath: verified.canonicalPath,
      verificationDigest: verified.verificationDigest,
      scopes,
      authorizedAt: now,
    });
    await transaction.projectAccessGrant.update({
      where: { id: requested.id },
      data: {
        locationId: location.id,
        authorizedById: requested.requestedById,
        status: "ACTIVE",
        scopes: [...scopes],
        allowAiProcessing,
        authorizationDigest,
        authorizedAt: now,
        revokedAt: null,
      },
    });
    await transaction.projectAccessGrant.updateMany({
      where: {
        projectId,
        status: "ACTIVE",
        id: { not: requested.id },
      },
      data: { status: "INVALIDATED", revokedAt: now },
    });
  }, { isolationLevel: "Serializable" });
  console.log(
    verifyOnly ? "Ubicación verificada. La solicitud permanece sin autorización." : allowAiProcessing
      ? "Ubicación verificada y autorizada para inventario y análisis inteligente."
      : "Ubicación verificada y autorizada únicamente para inventario local.",
  );
} finally {
  await database.$disconnect();
}
