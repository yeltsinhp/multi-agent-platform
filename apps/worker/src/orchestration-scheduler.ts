import { Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { planDocument } from "../../web/lib/server/orchestration-plan.ts";
import { unresolvedConflictStates } from "../../web/lib/server/collaboration-decisions.ts";
import { inspectReadyUnits } from "../../web/lib/server/orchestration-readiness.ts";
import { consolidateOrchestration } from "../../web/lib/server/orchestration-results.ts";

export async function readyOrchestrationJobs(tx: Prisma.TransactionClient, machineId: string) {
  const plans = await tx.orchestrationPlan.findMany({ where: { status: "APPROVED", startedAt: { not: null }, OR: [
    { cancelledAt: null, pausedAt: null, executions: { some: { machineId, status: "PENDING" } } },
    { synthesis: { equals: Prisma.DbNull }, executions: { some: { machineId, status: { in: ["BLOCKED", "FAILED", "CANCELLED"] } } },
      AND: { executions: { none: { status: "RUNNING" } } } },
  ] },
    include: { executions: true, board: { include: { task: true } } } });
  const ready: { id: string; priority: number }[] = [];
  for (const plan of plans) {
    const parsed = planDocument.safeParse(plan.document);
    if (!parsed.success || digest(plan.document) !== plan.digest) continue;
    const conflicts = await tx.collaborationConflict.findMany({ where: { workspaceId: plan.workspaceId, taskId: plan.taskId,
      status: { in: unresolvedConflictStates } }, select: { scopeKey: true } });
    const open = !plan.pausedAt && !plan.cancelledAt && !plan.board.closedAt && ["READY", "IN_REVIEW"].includes(plan.board.task.status);
    const eligible = open ? (await inspectReadyUnits(tx, plan, parsed.data, plan.executions,
      new Set(conflicts.map(({ scopeKey }) => scopeKey)))).eligible : [];
    for (const job of plan.executions.filter(({ id, machineId: machine }) => machine === machineId && eligible.includes(id)))
      ready.push({ id: job.id, priority: parsed.data.request.priority });
    if (!eligible.length && !plan.executions.some(({ status }) => status === "RUNNING")) {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "collaborationTask"
        WHERE id = ${plan.taskId} FOR UPDATE SKIP LOCKED`;
      if (locked.length) await consolidateOrchestration(tx, plan.id);
    }
  }
  return ready.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id)).map(({ id }) => id);
}
