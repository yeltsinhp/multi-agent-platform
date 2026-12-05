import { randomUUID } from "node:crypto";
import { getPrisma, type createPrismaClient } from "@multi-agent-platform/database";
import { readyOrchestrationJobs } from "./orchestration-scheduler.js";

type DatabaseClient = ReturnType<typeof createPrismaClient>;

export interface ClaimedAnalysis {
  id: string;
  leaseToken: string;
}

type EcosystemClaim = ClaimedAnalysis & { kind: "ECOSYSTEM" };
type CollaborationClaim = ClaimedAnalysis & { kind: "COLLABORATION" };

export function claimNextWorkerAnalysis(workerId: string, database: DatabaseClient, machineId: string) {
  return claimAnalysis(workerId, database, new Date(), machineId, true);
}

export async function claimNextAnalysis(
  workerId: string,
  database: DatabaseClient = getPrisma(),
  now = new Date(),
  machineId?: string,
): Promise<ClaimedAnalysis | null> {
  return claimAnalysis(workerId, database, now, machineId, false);
}

async function claimAnalysis(
  workerId: string, database: DatabaseClient, now: Date, machineId: string | undefined, includeEcosystems: boolean,
): Promise<ClaimedAnalysis | EcosystemClaim | CollaborationClaim | null> {
  return database.$transaction(async (transaction) => {
  await transaction.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(30303)`;
  await transaction.projectAnalysis.updateMany({
    where: { status: "RUNNING", leaseExpiresAt: { lt: now }, attempt: { gte: 3 }, activeSessionId: null },
    data: { status: "FAILED", completedAt: now, errorCode: "RECOVERY_LIMIT", leaseToken: null, leaseExpiresAt: null },
  });
  if (includeEcosystems) await transaction.ecosystemAnalysis.updateMany({
    where: { status: "RUNNING", leaseExpiresAt: { lt: now }, attempt: { gte: 3 }, activeSessionId: null },
    data: { status: "FAILED", completedAt: now, errorCode: "RECOVERY_LIMIT", leaseToken: null, leaseExpiresAt: null },
  });
  const busy = { OR: [{ status: "RUNNING" as const, leaseExpiresAt: { gte: now } }, { activeSessionId: { not: null } }] };
  const active = await transaction.projectAnalysis.count({ where: busy })
    + await transaction.ecosystemAnalysis.count({ where: busy })
    + await transaction.collaborationExecution.count({ where: busy });
  const qualify = [
    ...(active >= 2 ? [] : [{ status: "PENDING" as const, attempt: { lt: 3 } }]),
    { status: "RUNNING" as const, leaseExpiresAt: { lt: now }, attempt: { lt: 3 },
      ...(active >= 2 ? { activeSessionId: { not: null } } : {}) },
    { status: "BLOCKED" as const, errorCode: "INTERRUPTION_UNCONFIRMED", activeSessionId: { not: null }, attempt: { lt: 3 } },
  ];
  const machinePaused = machineId !== undefined && Boolean(await transaction.localMachine.count({
    where: { id: machineId, providerPauseCode: { not: null } },
  }));
  const allowLocalOrRecovery = machinePaused ? { OR: [{ mode: "LOCAL_INVENTORY" as const },
    { activeSessionId: { not: null } }] } : {};
  const candidate = await transaction.projectAnalysis.findFirst({
    where: {
      ...(machineId === undefined ? {} : { location: { machineId } }),
      OR: qualify,
      AND: [allowLocalOrRecovery],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true },
  });
  const ecosystem = includeEcosystems && machineId !== undefined ? await transaction.ecosystemAnalysis.findFirst({
    where: { OR: qualify, AND: [{ OR: [{ machineId: null }, { machineId }] }, allowLocalOrRecovery] },
    orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true },
  }) : null;
  const leaseToken = randomUUID();
  const leaseExpiresAt = new Date(now.getTime() + 30_000);
  const data = { status: "RUNNING" as const, workerId, leaseToken, leaseExpiresAt,
    completedAt: null, errorCode: null, attempt: { increment: 1 } };
  if (includeEcosystems && machineId !== undefined) {
    await transaction.collaborationExecution.updateMany({
      where: { machineId, status: "RUNNING", leaseExpiresAt: { lt: now }, attempt: { gte: 3 }, activeSessionId: null },
      data: { status: "FAILED", completedAt: now, errorCode: "RECOVERY_LIMIT", leaseToken: null, leaseExpiresAt: null },
    });
    const regular = await transaction.collaborationExecution.findFirst({
      where: { machineId, OR: qualify, ...(machinePaused ? { activeSessionId: { not: null } } : {}),
        AND: [{ OR: [{ orchestrationPlanId: null }, { status: { not: "PENDING" } }] }] },
      orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true },
    });
    const planned = active < 2
      ? (await readyOrchestrationJobs(transaction, machineId))[0] : undefined;
    const collaboration = regular ?? (planned ? await transaction.collaborationExecution.findUnique({
      where: { id: planned }, select: { id: true, createdAt: true },
    }) : null);
    if (collaboration && (!candidate || collaboration.createdAt <= candidate.createdAt)
      && (!ecosystem || collaboration.createdAt <= ecosystem.createdAt)) {
      const claimed = await transaction.collaborationExecution.updateMany({ where: { id: collaboration.id, OR: qualify,
        ...(!regular ? { cancelRequestedAt: null, consentRevokedAt: null,
          orchestrationPlan: { pausedAt: null, cancelledAt: null, status: "APPROVED" },
          board: { closedAt: null, task: { status: { in: ["READY", "IN_REVIEW"] }, workspace: { status: "ACTIVE" } } },
        } : {}),
      }, data });
      return claimed.count === 1 ? { id: collaboration.id, leaseToken, kind: "COLLABORATION" } : null;
    }
  }
  if (ecosystem !== null && (candidate === null || ecosystem.createdAt < candidate.createdAt)) {
    const claimed = await transaction.ecosystemAnalysis.updateMany({
      where: { id: ecosystem.id, OR: qualify }, data,
    });
    return claimed.count === 1 ? { id: ecosystem.id, leaseToken, kind: "ECOSYSTEM" } : null;
  }
  if (candidate === null) return null;
  const claimed = await transaction.projectAnalysis.updateMany({
    where: {
      id: candidate.id,
      OR: qualify,
    },
    data: {
      ...data,
      startedAt: now,
      errorMessage: null,
    },
  });
  return claimed.count === 1 ? { id: candidate.id, leaseToken } : null;
  });
}

export async function renewLease(
  claim: ClaimedAnalysis,
  workerId: string,
  database: DatabaseClient = getPrisma(),
): Promise<boolean> {
  const where = {
      id: claim.id,
      status: "RUNNING" as const,
      leaseToken: claim.leaseToken,
      workerId,
      leaseExpiresAt: { gt: new Date() },
  };
  const data = { leaseExpiresAt: new Date(Date.now() + 30_000) };
  const result = "kind" in claim && claim.kind === "COLLABORATION"
    ? await database.collaborationExecution.updateMany({ where, data })
    : "kind" in claim
    ? await database.ecosystemAnalysis.updateMany({ where, data })
    : await database.projectAnalysis.updateMany({ where, data });
  return result.count === 1;
}
