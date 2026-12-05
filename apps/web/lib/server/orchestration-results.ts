import { Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { planDocument } from "./orchestration-plan.ts";
import { criterionEvaluations } from "./orchestration-criteria.ts";
import { inspectReadyUnits } from "./orchestration-readiness.ts";
import { unresolvedConflictStates } from "./collaboration-decisions.ts";

const reviewPayload = z.object({ verdict: z.string(), reviewedId: z.string() });
const assessment = z.object({
  planDigest: z.string(), publicationId: z.string(), evaluations: criterionEvaluations,
  decisions: z.array(z.object({ scopeKey: z.string(), entryId: z.string() })),
});
const resultPayload = z.object({ content: z.string(), certainty: z.string().optional() });
const evidenceRef = z.array(z.object({ id: z.string(), digest: z.string() }));

export async function refreshTaskOrchestration(tx: Prisma.TransactionClient, scope: { workspaceId: string; taskId: string }) {
  const plans = await tx.orchestrationPlan.findMany({ where: { workspaceId: scope.workspaceId, taskId: scope.taskId,
    startedAt: { not: null }, cancelledAt: null }, select: { id: true } });
  for (const plan of plans) await consolidateOrchestration(tx, plan.id);
}

export async function consolidateOrchestration(tx: Prisma.TransactionClient, planId: string) {
  const plan = await tx.orchestrationPlan.findUniqueOrThrow({ where: { id: planId },
    include: { executions: { include: { turns: { orderBy: { position: "desc" }, include: { result: true } } } },
      board: { include: { task: true } } } });
  if (!plan.startedAt || plan.executions.some(({ status }) => status === "RUNNING")) return;
  const document = planDocument.parse(plan.document);
  if (!document.acceptance && plan.synthesis) return; // Conserva la síntesis histórica de 07.1.
  const scope = { workspaceId: plan.workspaceId, taskId: plan.taskId, boardId: plan.boardId };
  const keys = [...new Set(document.units.flatMap(({ decisionKeys }) => decisionKeys))];
  const conflicts = await tx.collaborationConflict.findMany({ where: { ...scope, scopeKey: { in: keys } },
    orderBy: { id: "asc" }, select: { id: true, scopeKey: true, status: true, revision: true } });
  const decisions = await tx.collaborationDecision.findMany({ where: { ...scope, scopeKey: { in: keys } },
    orderBy: { scopeKey: "asc" }, select: { scopeKey: true, entryId: true } });
  const blocking = new Set(conflicts.filter(({ status }) => unresolvedConflictStates.includes(status)).map(({ scopeKey }) => scopeKey));
  const reconciliation = plan.executions.filter(({ activeSessionId }) => activeSessionId !== null).map(({ orchestrationUnitId, id, errorCode }) =>
    ({ unitId: orchestrationUnitId, executionId: id, reason: errorCode ?? "INTERRUPTION_UNCONFIRMED" }));
  const boardOpen = !plan.board.closedAt && ["READY", "IN_REVIEW"].includes(plan.board.task.status);
  const { eligible, reasons } = boardOpen
    ? await inspectReadyUnits(tx, plan, document, plan.executions, blocking)
    : { eligible: [], reasons: new Map(document.units.map(({ id }) => [id, "TASK_NOT_ACTIVE"])) };
  const history = z.array(z.json()).parse(plan.synthesisHistory);
  const previous = plan.synthesis ? [{ digest: digest(plan.synthesis), value: plan.synthesis }] : [];
  if (eligible.length && !plan.pausedAt && !plan.cancelledAt && !reconciliation.length) {
    if (plan.synthesis) await tx.orchestrationPlan.update({ where: { id: plan.id },
      data: { synthesis: Prisma.DbNull, synthesisHistory: [...history, ...previous] } });
    return;
  }

  const jobs = new Map(plan.executions.map((execution) => [execution.orchestrationUnitId, execution]));
  const graph = new Map(document.units.map((unit) => [unit.id, unit]));
  const roots = new Map<string, { unitId: string; reason: string }[]>();
  function blockingRoots(unitId: string): { unitId: string; reason: string }[] {
    if (roots.has(unitId)) return roots.get(unitId)!;
    const unit = graph.get(unitId)!;
    const job = jobs.get(unitId);
    if (job?.status === "COMPLETED") return [];
    const direct = job?.errorCode ?? (job && ["BLOCKED", "FAILED", "CANCELLED"].includes(job.status) ? job.status : null)
      ?? (unit.decisionKeys.some((key) => blocking.has(key)) ? "UNRESOLVED_DECISION" : reasons.get(unitId));
    const inherited = direct ? [{ unitId, reason: direct }] : unit.dependencies.flatMap(blockingRoots);
    const distinct = [...new Map(inherited.map((item) => [item.unitId, item])).values()];
    roots.set(unitId, distinct);
    return distinct;
  }

  const units = document.units.map((unit) => {
    const execution = jobs.get(unit.id);
    const work = execution?.turns.find(({ kind, resultId }) => resultId && ["WORK", "CORRECT"].includes(kind));
    const review = execution?.turns.find(({ kind, resultId }) => resultId && kind === "VERIFY");
    const verdict = reviewPayload.safeParse(review?.result?.payload).data;
    const verified = execution?.status === "COMPLETED" && Boolean(work?.result)
      && (!unit.reviewerId || (verdict?.verdict === "APPROVED" && verdict.reviewedId === work?.resultId
        && review?.participantId === unit.reviewerId && review.participantId !== work?.participantId));
    const payload = resultPayload.safeParse(work?.result?.payload).data;
    const causes = blockingRoots(unit.id);
    return { unitId: unit.id, projectId: unit.projectId, dependencies: unit.dependencies, criteria: unit.criteria,
      status: execution?.status ?? "PENDING", reason: causes.some((cause) => cause.unitId === unit.id) ? causes[0]!.reason
        : causes.length ? "DEPENDENCY_BLOCKED" : unit.dependencies.some((id) => jobs.get(id)?.status !== "COMPLETED") ? "DEPENDENCY_PENDING" : null,
      causes, verification: verified ? "SATISFIED" : "PENDING", resultId: verified ? work!.resultId : null,
      reviewId: review?.resultId ?? null, verifierId: review?.participantId ?? null,
      evidence: verified ? work!.result!.evidence : [], observation: verified ? payload?.content ?? null : null,
      classification: verified ? payload?.certainty ?? "UNCLASSIFIED" : null,
      limitation: verified ? null : execution?.errorCode ?? "Resultado obligatorio sin verificación vigente" };
  });

  const reportIds = [...new Set(document.units.flatMap(({ evidence }) => evidence.map(({ id }) => id)))];
  const evidence = document.acceptance && reportIds.length ? await tx.projectAnalysisEvidence.findMany({
    where: { id: { in: reportIds }, analysis: { workspaceId: plan.workspaceId, status: { in: ["COMPLETED", "PARTIAL"] } } },
    select: { id: true, digest: true, analysis: { select: { id: true, projectId: true,
      project: { select: { analysisStatus: true } } } } },
  }) : [];
  const latest = await tx.projectAnalysis.findMany({ where: { workspaceId: plan.workspaceId,
    projectId: { in: [...new Set(evidence.map(({ analysis }) => analysis.projectId))] }, status: { in: ["COMPLETED", "PARTIAL"] } },
  orderBy: [{ projectId: "asc" }, { version: "desc" }], distinct: ["projectId"], select: { id: true } });
  const currentEvidence = new Map(evidence.filter(({ analysis }) => analysis.project.analysisStatus !== "OUTDATED"
    && latest.some(({ id }) => id === analysis.id)).map(({ id, digest }) => [id, digest]));
  const criteria = (document.acceptance ?? []).map((criterion) => {
    const evaluations = units.filter((unit) => unit.criteria.includes(criterion.description)).map((unit) => {
      const turns = jobs.get(unit.unitId)?.turns ?? [];
      const review = turns.find(({ resultId }) => resultId && resultId === unit.reviewId);
      const saved = assessment.safeParse(review?.criterionAssessment).data;
      const effective = decisions.filter(({ scopeKey }) => graph.get(unit.unitId)!.decisionKeys.includes(scopeKey));
      const candidate = saved?.planDigest === plan.digest && saved.publicationId === unit.resultId
        ? saved.evaluations.find(({ criterionId }) => criterionId === criterion.id) : undefined;
      const refs = (evidenceRef.safeParse(unit.evidence).data ?? []).filter(({ id }) => candidate?.evidenceIds.includes(id));
      const stale = candidate && (digest(effective) !== digest(saved!.decisions)
        || refs.length !== candidate.evidenceIds.length || refs.some(({ id, digest }) => currentEvidence.get(id) !== digest));
      return { unitId: unit.unitId, publicationId: unit.resultId, reviewId: unit.reviewId,
        verifierId: unit.verifierId, evidence: refs, decisions: effective,
        status: unit.reason && unit.reason !== "DEPENDENCY_PENDING" || [...blocking].some((key) => graph.get(unit.unitId)!.decisionKeys.includes(key))
          ? "BLOCKED" : stale ? "PENDING" : candidate?.status ?? "PENDING",
        reason: stale ? "Cambió la evidencia o la decisión efectiva; se requiere reevaluación." : candidate?.reason ?? unit.limitation,
        limitation: candidate?.limitation ?? null, missing: candidate?.missing ?? null };
    });
    const statuses = evaluations.map(({ status }) => status);
    const status = ["BLOCKED", "NOT_SATISFIED", "INSUFFICIENT_EVIDENCE", "PENDING"].find((value) => statuses.includes(value))
      ?? (statuses.length === 0 ? "PENDING" : statuses.every((value) => value === "SATISFIED") ? "SATISFIED" : "NOT_APPLICABLE");
    return { ...criterion, status, evaluations };
  });
  const criteriaPending = document.acceptance ? criteria.filter(({ required, status }) => required && status !== "SATISFIED")
    .map(({ description }) => description) : [...new Set(units.filter(({ verification }) => verification !== "SATISFIED").flatMap(({ criteria }) => criteria))];
  const accepted = units.filter(({ resultId }) => resultId).length;
  const allAccepted = units.length > 0 && accepted === units.length;
  const pending = units.some(({ status }) => status === "PENDING");
  const cancelled = Boolean(plan.cancelledAt) || units.every(({ status }) => status === "CANCELLED");
  const outcome = reconciliation.length ? "BLOCKED" : cancelled ? "CANCELLED"
    : allAccepted && !criteriaPending.length && !blocking.size ? "COMPLETED"
    : plan.pausedAt && pending ? "PAUSED" : accepted ? "PARTIAL"
    : units.every(({ status }) => status === "FAILED") ? "FAILED" : "BLOCKED";
  const synthesis = { planId: plan.id, version: plan.version, planDigest: plan.digest,
    objective: document.objective, included: document.projects, excluded: document.exclusions, scope: document.inferredScope ?? null,
    units, conflicts, decisions, criteria, criteriaPending, reconciliation, outcome,
    provisional: reconciliation.length > 0 || outcome === "PAUSED" || (!cancelled && pending),
    budget: { limit: document.request.budget, used: plan.executions.reduce((sum, job) => sum + job.modelRequestCount, 0) },
    limitations: [...document.uncertainties, "La síntesis usa evidencia persistida y no ejecuta código ni realiza cambios."],
    recommendation: outcome === "COMPLETED" ? "Consultar los resultados y sus límites."
      : outcome === "PAUSED" ? "Reanudar como OWNER tras verificar las autorizaciones."
      : reconciliation.length ? "Confirmar la interrupción de las sesiones propias pendientes."
      : "Revisar las causas registradas y resolver los bloqueos o solicitar una nueva aprobación cuando proceda.",
  };
  if (digest(plan.synthesis) === digest(synthesis)) return;
  await tx.orchestrationPlan.update({ where: { id: plan.id }, data: { synthesis,
    synthesisHistory: [...history, ...previous] } });
}
