import { classifyProviderError } from "../../core/src/provider-errors.ts";
import { type Prisma } from "./generated/prisma/client.ts";
import { getPrisma } from "./client.ts";

export async function lockProvider(tx: Prisma.TransactionClient, machineId: string) {
  await tx.$queryRaw`SELECT id FROM "localMachine" WHERE id = ${machineId} FOR UPDATE`;
  return tx.localMachine.findUniqueOrThrow({ where: { id: machineId } });
}

export async function recordProviderPause(database: ReturnType<typeof getPrisma>, machineId: string,
  executionId: string, source: string, error: unknown, stillOwned: (tx: Prisma.TransactionClient) => Promise<boolean>) {
  const { pause, retryAfterMs } = classifyProviderError(error);
  if (!pause) return;
  return database.$transaction(async (tx) => {
    const machine = await lockProvider(tx, machineId);
    if (!await stillOwned(tx)) return;
    const now = new Date();
    const candidate = retryAfterMs === null ? null : new Date(now.getTime() + retryAfterMs);
    const previous = machine.providerRetryNotBefore;
    const deadline = candidate && (!previous || candidate > previous) ? candidate : previous;
    const code = machine.providerPauseCode === "OPENCODE_AUTH" ? machine.providerPauseCode : pause;
    if (code === machine.providerPauseCode && deadline?.getTime() === previous?.getTime()) return true;
    await tx.localMachine.update({ where: { id: machineId }, data: { providerPauseCode: code,
      providerPausedAt: now, providerRetryNotBefore: deadline } });
    await tx.providerEvent.create({ data: { machineId, executionId, source, kind: "PAUSED", code: pause, retryNotBefore: deadline } });
    return true;
  });
}

export async function authorizeProviderRecovery(database: ReturnType<typeof getPrisma>, machineId: string) {
  return database.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(30303)`;
    const machine = await lockProvider(tx, machineId);
    if (machine.status !== "ACTIVE") throw new Error("MACHINE_NOT_ACTIVE");
    if (!machine.providerPauseCode) return false;
    const now = Date.now();
    if (machine.providerRetryNotBefore && machine.providerRetryNotBefore.getTime() > now) throw new Error("RETRY_AFTER_PENDING");
    const observation = await tx.providerObservation.findUnique({ where: { machineId } });
    const value = observation?.snapshot as { service?: string; selection?: string; authentication?: string } | null;
    if (!observation || now - observation.checkedAt.getTime() > 60_000
      || observation.checkedAt < (machine.providerPausedAt ?? new Date(0))
      || value?.service !== "AVAILABLE" || value.selection !== "AVAILABLE" || value.authentication === "AUTH_REQUIRED")
      throw new Error("DIAGNOSTIC_REQUIRED");
    const unsettled = { OR: [{ status: "RUNNING" as const, leaseExpiresAt: { gt: new Date(now) } }, { activeSessionId: { not: null } }] };
    if (await tx.projectAnalysis.count({ where: { ...unsettled, mode: "INTELLIGENT", location: { machineId } } })
      || await tx.ecosystemAnalysis.count({ where: { ...unsettled, mode: "INTELLIGENT", machineId } })
      || await tx.collaborationExecution.count({ where: { ...unsettled, machineId } })) throw new Error("SESSION_RECONCILIATION_REQUIRED");
    await tx.localMachine.update({ where: { id: machineId }, data: { providerPauseCode: null, providerPausedAt: null, providerRetryNotBefore: null } });
    await tx.providerEvent.create({ data: { machineId, kind: "RECOVERY_AUTHORIZED", source: "LOCAL_OPERATOR", code: machine.providerPauseCode } });
    return true;
  });
}
