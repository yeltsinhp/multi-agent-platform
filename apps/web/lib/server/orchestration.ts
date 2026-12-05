import { getPrisma, Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { key } from "./collaboration-protocol.ts";
import { planDocument, planningRequest, validatePlan, type PlanDocument } from "./orchestration-plan.ts";
import { ServiceError } from "./errors.ts";
import { assertFeedbackTestDatabase, feedbackPlan } from "./collaboration-feedback.ts";
import { unresolvedConflictStates } from "./collaboration-decisions.ts";
import { resolveOrchestrationScope } from "./orchestration-scope.ts";
import { defineCriteria } from "./orchestration-criteria.ts";
import { consolidateOrchestration } from "./orchestration-results.ts";
import { pendingAuthorization } from "./orchestration-readiness.ts";

const commands = z.discriminatedUnion("action", [
  z.object({ action: z.literal("propose"), taskId: key, request: planningRequest }).strict(),
  z.object({ action: z.literal("revise"), taskId: key, planId: key, digest: key, units: planDocument.shape.units }).strict(),
  z.object({ action: z.literal("approve"), taskId: key, planId: key, digest: key }).strict(),
  z.object({ action: z.literal("reject"), taskId: key, planId: key, digest: key }).strict(),
  z.object({ action: z.literal("start"), taskId: key, planId: key, digest: key, machineId: key, consent: z.literal(true) }).strict(),
  z.object({ action: z.literal("cancel"), taskId: key, planId: key, digest: key }).strict(),
  z.object({ action: z.literal("pause"), taskId: key, planId: key, digest: key }).strict(),
  z.object({ action: z.literal("resume"), taskId: key, planId: key, digest: key }).strict(),
  z.object({ action: z.literal("authorizeScope"), taskId: key, planId: key, digest: key, projectId: key }).strict(),
]);
const pin = z.object({ versionId: key, digest: key, manifestDigest: key, effectivePermissions: z.tuple([]),
  delegations: z.array(z.object({ fromId: key, toId: key })),
  skills: z.array(z.object({ versionId: key, definitionId: key, digest: key })) });
const failure = (code: string, text: string, status = 409) => new ServiceError(
  status === 404 ? "NOT_FOUND" : "CONFLICT", `${text} (${code})`, status);
type Scope = { workspaceId: string; taskId: string };

const manifestDocument = z.object({ agents: z.array(z.object({ assignmentId: key, slug: key, model: z.string().nullable(),
  versionId: key, digest: key, definitionId: key, version: z.number(), skills: pin.shape.skills })), delegations: pin.shape.delegations });

async function catalog(tx: Prisma.TransactionClient, scope: Scope, projects?: string[]) {
  const rows = await tx.collaborationParticipant.findMany({
    where: { ...scope, withdrawnAt: null, assignment: { enabled: true, project: { status: "ACTIVE" },
      version: { definition: { status: "ACTIVE" } } } },
    include: { manifest: true, assignment: { include: { version: true,
      skills: { where: { enabled: true }, include: { version: { include: { definition: true } } } } } } },
    orderBy: { id: "asc" },
  });
  const current = (await Promise.all(rows.map(async (row) => {
    const parsed = pin.safeParse(row.snapshot);
    if (!parsed.success) return null;
    const value = parsed.data;
    const version = await tx.specialistVersion.findFirst({ where: { id: value.versionId, definitionId: row.assignment.definitionId,
      published: true, digest: value.digest, definition: { status: "ACTIVE" } } });
    if (!version || digest(row.manifest.document) !== value.manifestDigest || row.manifest.digest !== value.manifestDigest
      || value.skills.some((skill) => !row.assignment.skills.some((link) => link.definitionId === skill.definitionId
        && link.version.definition.status === "ACTIVE"))) return null;
    return { ...row, assignment: { ...row.assignment, version }, delegations: value.delegations, proposed: false };
  }))).filter((row) => row !== null);
  if (!projects?.length) return current;
  const assignments = await tx.specialistAssignment.findMany({ where: { workspaceId: scope.workspaceId, projectId: { in: projects },
    enabled: true, project: { status: "ACTIVE" }, version: { published: true, definition: { status: "ACTIVE", kind: { in: ["PRIMARY", "BOTH"] } } } },
    include: { version: { include: { definition: true } }, skills: { where: { enabled: true },
      include: { version: { include: { definition: true } } } } }, orderBy: { id: "asc" } });
  const manifests = await tx.teamManifest.findMany({ where: { workspaceId: scope.workspaceId, projectId: { in: projects } },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }], distinct: ["projectId"] });
  const existing = await tx.collaborationParticipant.findMany({ where: scope, select: { assignmentId: true } });
  return [...current, ...assignments.flatMap((assignment) => {
    if (existing.some(({ assignmentId }) => assignmentId === assignment.id)) return [];
    const manifest = manifests.find(({ projectId }) => projectId === assignment.projectId);
    const document = manifestDocument.safeParse(manifest?.document);
    if (!manifest || !document.success || digest(manifest.document) !== manifest.digest) return [];
    const agent = document.data.agents.find((item) => item.assignmentId === assignment.id);
    if (!agent || agent.versionId !== assignment.versionId || agent.digest !== assignment.version.digest
      || agent.skills.length !== assignment.skills.length || agent.skills.some((skill) => !assignment.skills.some((link) =>
        link.versionId === skill.versionId && link.definitionId === skill.definitionId && link.version.digest === skill.digest
        && link.version.published && link.version.definition.status === "ACTIVE"))) return [];
    const description = z.object({ description: z.string(), instructions: z.string() }).safeParse(assignment.version.content).data;
    const role = /verific|revis|review|validat/iu.test(description?.description ?? "") ? "VERIFIER" : "SPECIALIST";
    return [{ id: `planned-${digest([scope.taskId, assignment.id]).slice(0, 40)}`, ...scope, role,
      assignmentId: assignment.id, projectId: assignment.projectId, manifestId: manifest.id, assignment,
      delegations: document.data.delegations, proposed: true,
      snapshot: { ...agent, manifestDigest: manifest.digest, delegations: document.data.delegations, effectivePermissions: [] } }];
  })];
}

async function reports(tx: Prisma.TransactionClient, workspaceId: string, projectIds: string[]) {
  return tx.projectAnalysis.findMany({
    where: { workspaceId, projectId: { in: projectIds }, status: { in: ["COMPLETED", "PARTIAL"] },
      project: { status: "ACTIVE", analysisStatus: { not: "OUTDATED" } } },
    orderBy: [{ projectId: "asc" }, { version: "desc" }], distinct: ["projectId"],
    select: { id: true, version: true, projectId: true, evidences: {
      select: { id: true, digest: true }, orderBy: [{ kind: "asc" }, { id: "asc" }], take: 3,
    } },
  });
}

async function propose(tx: Prisma.TransactionClient, scope: Scope, task: {
  objective: string; constraints: string[]; criteria: string[]; ecosystemId: string | null; projects: { projectId: string }[];
}, request: z.output<typeof planningRequest>): Promise<PlanDocument> {
  let projects = task.projects.map(({ projectId }) => projectId).sort();
  const normalize = (text: string) => ` ${text.normalize("NFKC").toLocaleLowerCase("es")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const description = normalize(request.description);
  const named = request.targetProjectId || !task.ecosystemId ? [] : (await tx.project.findMany({
    where: { workspaceId: scope.workspaceId, id: { in: projects }, status: "ACTIVE" },
    select: { id: true, name: true, slug: true },
  })).filter(({ name, slug }) => [name, slug].some((alias) => alias.length >= 4 && description.includes(normalize(alias))));
  const target = request.targetProjectId ?? (named.length === 1 ? named[0]?.id : undefined);
  if (target && !projects.includes(target)) throw failure("SCOPE_REQUIRED", "El objetivo debe pertenecer a la tarea");
  const inferred = target && task.ecosystemId
    ? await resolveOrchestrationScope(tx, scope.workspaceId, task.ecosystemId, target, projects, request.description) : null;
  if (target) projects = [target, ...projects.filter((id) => id !== target && inferred?.candidates.some((item) =>
    item.projectId === id && item.classification === "CONTRACT_REVIEW"))];
  const candidates = await catalog(tx, scope, projects);
  const sources = await reports(tx, scope.workspaceId, projects);
  const exclusions = inferred ? inferred.candidates.filter(({ projectId }) => projectId && !projects.includes(projectId)).map(({ projectId }) => projectId!)
    : task.ecosystemId ? (await tx.ecosystemNode.findMany({ where: { workspaceId: scope.workspaceId,
    ecosystemId: task.ecosystemId, removedAt: null, projectId: { not: null, notIn: projects } },
    orderBy: { id: "asc" }, take: 200, select: { projectId: true } })).map(({ projectId }) => projectId!) : [];
  const uncertainties: string[] = [];
  const acceptance = defineCriteria(scope.taskId, task.criteria, request.criterionRequirements ?? []);
  if (acceptance.length > 12) throw failure("CRITERIA_LIMIT", "Máximo de doce criterios");
  if (named.length > 1) uncertainties.push("La solicitud menciona varios proyectos; el OWNER puede fijar el objetivo.");
  if (inferred?.uncertainty) uncertainties.push(inferred.uncertainty);
  if (exclusions.length) uncertainties.push("Los proyectos del ecosistema fuera de la tarea requieren autorización explícita.");
  const units: PlanDocument["units"] = [];
  for (const projectId of projects) {
    const terms = new Set(`${task.objective} ${request.description}`.toLowerCase().match(/\p{L}{5,}/gu) ?? []);
    const byRelevance = candidates.filter((item) => item.projectId === projectId && item.role !== "VERIFIER")
      .map((item) => ({ item, score: [...terms].filter((term) =>
        JSON.stringify(item.assignment.version.content).toLowerCase().includes(term)).length }))
      .sort((a, b) => b.score - a.score);
    const team = candidates.filter((item) => item.projectId === projectId);
    const author = byRelevance[0]?.item ?? team.find((item) => item.proposed);
    const reviewer = team.find((item) => item.role === "VERIFIER" && item.id !== author?.id)
      ?? team.find((item) => item.proposed && item.id !== author?.id);
    const source = sources.find((item) => item.projectId === projectId);
    if (!author || !reviewer || !source?.evidences.length) {
      uncertainties.push(`Proyecto ${projectId}: falta informe vigente, especialista o verificador independiente.`);
      continue;
    }
    const previous = units.at(-1);
    const parent = target && projectId !== target && inferred?.candidates.some((item) => item.projectId === projectId
      && item.classification === "CONTRACT_REVIEW") ? units.find((unit) => unit.projectId === target) : undefined;
    units.push({ id: `unit-${units.length + 1}`, projectId, participantId: author.id, reviewerId: reviewer.id,
      kind: parent ? "CONTRACT_REVIEW" : "ANALYSIS", objective: parent
        ? `Contrastar el resultado aceptado con la evidencia de este proyecto. ${task.objective}`.slice(0, 400) : task.objective.slice(0, 400),
      criteria: acceptance.map(({ description }) => description), dependencies: [...new Set([...(request.strategy === "SEQUENTIAL" && previous ? [previous.id] : []),
        ...(parent ? [parent.id] : [])])],
      decisionKeys: [], delegateFrom: null, evidence: [...source.evidences, ...parent?.evidence ?? []].slice(0, 8),
      promptLimit: 2 + (projectId === target ? request.correctionBudget ?? 0 : 0) });
  }
  const intent = `${task.objective} ${request.description}`;
  const classification = [
    [/impacto|dependenc/iu, "impacto"], [/contrat|compatib/iu, "contratos"],
    [/prueba|test/iu, "pruebas"], [/arquitect/iu, "arquitectura"],
  ] as const;
  return planDocument.parse({ request, objective: task.objective.slice(0, 400), constraints: task.constraints,
    classification: ["análisis", ...classification.filter(([matcher]) => matcher.test(intent)).map(([, label]) => label)],
    projects, exclusions, uncertainties, units, acceptance, pins: selectedPins(units, candidates),
    ...(inferred ? { inferredScope: inferred } : {}),
    proposedTeam: candidates.filter((item) => item.proposed && units.some((unit) => [unit.participantId, unit.reviewerId].includes(item.id)))
      .map((item) => ({ id: item.id, assignmentId: item.assignmentId, projectId: item.projectId, manifestId: item.manifestId,
        snapshot: item.snapshot, role: units.some(({ reviewerId }) => reviewerId === item.id) ? "VERIFIER" : "SPECIALIST",
        reason: units.some(({ reviewerId }) => reviewerId === item.id)
          ? "Revisión independiente de evidencia vigente y criterios del proyecto." : "Responsabilidad técnica y afinidad con la solicitud." })) });
}

function selectedPins(units: PlanDocument["units"], candidates: Awaited<ReturnType<typeof catalog>>) {
  const ids = new Set(units.flatMap(({ participantId, reviewerId }) => [participantId, reviewerId]));
  return candidates.filter(({ id }) => ids.has(id)).map(({ id, snapshot }) => ({ id, snapshotDigest: digest(snapshot) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function validateCurrent(tx: Prisma.TransactionClient, scope: Scope, document: PlanDocument, materialized: boolean) {
  const candidates = await catalog(tx, scope, materialized ? undefined : document.projects);
  const errors = validatePlan(document, candidates.map((item) => ({ ...item,
    role: document.proposedTeam?.find(({ id }) => id === item.id)?.role ?? item.role })));
  if (digest(selectedPins(document.units, candidates)) !== digest(document.pins)) errors.push("PINS_CHANGED");
  const graph = z.object({ ecosystemId: key, graphVersion: z.number().int() }).safeParse(document.inferredScope);
  if (graph.success && !await tx.ecosystem.count({ where: { workspaceId: scope.workspaceId, id: graph.data.ecosystemId,
    graphVersion: graph.data.graphVersion, status: "ACTIVE" } })) errors.push("SCOPE_CHANGED");
  const current = await reports(tx, scope.workspaceId, document.projects);
  for (const unit of document.units) for (const ref of unit.evidence) {
    const source = current.find((report) => report.evidences.some((entry) => entry.id === ref.id && entry.digest === ref.digest));
    if (!source) { errors.push("EVIDENCE_CHANGED"); continue; }
    if (!materialized || source.projectId === unit.projectId) continue;
    const destination = [unit.participantId, ...(unit.reviewerId ? [unit.reviewerId] : [])];
    if (await tx.collaborationEvidenceShare.count({ where: { ...scope, sourceProjectId: source.projectId,
      participantId: { in: destination }, evidenceId: ref.id, digest: ref.digest, revokedAt: null } }) !== destination.length)
      errors.push("EVIDENCE_SHARE_REQUIRED");
  }
  return [...new Set(errors)];
}

export async function listOrchestration(userId: string, workspaceId: string, taskId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    await requireActiveMembership(userId, workspaceId, tx);
    if (!await tx.collaborationTask.count({ where: { id: taskId, workspaceId } })) throw failure("NOT_FOUND", "Tarea no disponible", 404);
    const plans = await tx.orchestrationPlan.findMany({ where: { workspaceId, taskId }, orderBy: { version: "desc" }, take: 30,
      include: { executions: { select: { id: true, orchestrationUnitId: true, status: true, modelRequestCount: true,
        errorCode: true, createdAt: true, completedAt: true, machine: { select: { providerPauseCode: true, providerRetryNotBefore: true } },
        turns: { orderBy: { position: "asc" }, where: { result: { visibility: "SHARED" } },
          select: { id: true, kind: true, status: true, resultId: true, sessionId: true, model: true,
            criterionAssessment: true } } } } } });
    const conflicts = new Set((await tx.collaborationConflict.findMany({ where: { workspaceId, taskId,
      status: { in: unresolvedConflictStates } }, select: { scopeKey: true } })).map(({ scopeKey }) => scopeKey));
    return plans.map((plan) => {
      const statuses = plan.executions.map(({ status }) => status);
      const jobs = new Map(plan.executions.map((job) => [job.orchestrationUnitId, job.status]));
      const document = planDocument.parse(plan.document);
      const summary = z.object({ outcome: z.enum(["COMPLETED", "PARTIAL", "BLOCKED", "FAILED", "CANCELLED", "PAUSED"]),
        units: z.array(z.object({ unitId: key, reason: z.string().nullable() })).optional() }).safeParse(plan.synthesis).data;
      const units = document.units.map((unit) => {
        const status = jobs.get(unit.id) ?? "NOT_STARTED";
        const reason = status !== "PENDING" ? null : unit.decisionKeys.some((key) => conflicts.has(key))
          ? "UNRESOLVED_DECISION" : unit.dependencies.some((id) => jobs.get(id) !== "COMPLETED") ? "DEPENDENCY_PENDING" : null;
        return { id: unit.id, status, reason: status === "PENDING" && summary?.outcome !== "PAUSED"
          ? summary?.units?.find(({ unitId }) => unitId === unit.id)?.reason ?? reason : reason };
      });
      const executionState = !plan.startedAt ? null : statuses.includes("RUNNING")
        ? plan.cancelledAt ? "CANCELLING" : plan.pausedAt ? "PAUSE_REQUESTED" : "RUNNING"
        : plan.executions.some(({ errorCode }) => errorCode === "INTERRUPTION_UNCONFIRMED") ? "BLOCKED"
        : plan.cancelledAt ? "CANCELLED" : statuses.length > 0 && statuses.every((value) => value === "COMPLETED")
          ? summary?.outcome ?? (document.proposedTeam ? "BLOCKED" : "COMPLETED")
          : plan.pausedAt ? "PAUSED"
          : summary && summary.outcome !== "PAUSED" ? summary.outcome
          : statuses.includes("BLOCKED") || statuses.includes("FAILED") || units.some(({ reason }) => reason === "UNRESOLVED_DECISION")
            ? "BLOCKED" : "PENDING";
      return { ...plan, units, executionState, reserved: plan.executions.reduce((total, row) => total + row.modelRequestCount, 0),
        accepted: plan.executions.filter(({ status }) => status === "COMPLETED").map((row) => ({
          unitId: row.orchestrationUnitId,
          result: row.turns.filter(({ kind }) => ["WORK", "CORRECT"].includes(kind)).at(-1)?.resultId ?? null,
          review: row.turns.filter(({ kind }) => kind === "VERIFY").at(-1)?.resultId ?? null,
        })) };
    });
  }, { isolationLevel: "RepeatableRead" });
}

export async function orchestrationMetrics(userId: string, workspaceId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    await requireActiveMembership(userId, workspaceId, tx);
    const scope = { workspaceId, orchestrationPlanId: { not: null } };
    const statuses = await tx.collaborationExecution.groupBy({ by: ["status"], where: scope, _count: true });
    const count = (status: string) => statuses.find((entry) => entry.status === status)?._count ?? 0;
    const active = await tx.collaborationTurn.findMany({ where: { workspaceId, status: "RUNNING",
      execution: { ...scope, status: "RUNNING", leaseExpiresAt: { gt: new Date() }, activeSessionId: { not: null } } },
    distinct: ["participantId"], select: { participantId: true } });
    return { "Planes generados": await tx.orchestrationPlan.count({ where: { workspaceId } }),
      "Planes para aprobación": await tx.orchestrationPlan.count({ where: { workspaceId, status: "READY_FOR_APPROVAL" } }),
      "Unidades materializadas": statuses.reduce((total, entry) => total + entry._count, 0),
      "Unidades pendientes": count("PENDING"), "Unidades activas": count("RUNNING"), "Unidades bloqueadas": count("BLOCKED"),
      "Unidades completadas": count("COMPLETED"), "Agentes con sesión activa": active.length };
  }, { isolationLevel: "RepeatableRead" });
}

export async function changeOrchestration(userId: string, workspaceId: string, raw: unknown, db = getPrisma()) {
  const command = commands.parse(raw);
  const scope = { workspaceId, taskId: command.taskId };
  return db.$transaction(async (tx) => {
    if (command.action === "pause" || command.action === "resume")
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(30303)`;
    await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${scope.taskId} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${workspaceId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "workspaceMembership" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${userId} FOR SHARE`;
    await requireWorkspaceOwner(userId, workspaceId, tx);
    const board = await tx.collaborationBoard.findFirst({ where: { ...scope, closedAt: null },
      include: { task: { include: { projects: true } } } });
    if (!board) throw failure("NOT_FOUND", "Tablero de planificación no disponible", 404);
    const newest = await tx.orchestrationPlan.findFirst({ where: scope, orderBy: { version: "desc" } });
    if (command.action === "authorizeScope") {
      if (!newest || newest.id !== command.planId || newest.digest !== command.digest || newest.startedAt
        || digest(newest.document) !== newest.digest) throw failure("STALE_PLAN", "La propuesta de alcance cambió");
      const proposed = planDocument.parse(newest.document);
      const inferred = z.object({ origin: key }).safeParse(proposed.inferredScope);
      if (!board.task.ecosystemId || !inferred.success) throw failure("SCOPE_REQUIRED", "No hay alcance inferido");
      const current = await resolveOrchestrationScope(tx, workspaceId, board.task.ecosystemId, inferred.data.origin,
        board.task.projects.map(({ projectId }) => projectId), proposed.request.description);
      if (digest(current) !== digest(proposed.inferredScope) || !current?.candidates.some((item) =>
        item.projectId === command.projectId && item.classification === "CONTRACT_REVIEW"))
        throw failure("SCOPE_CHANGED", "Proyecto fuera del alcance candidato vigente");
      if (board.task.projects.length >= 12) throw failure("SCOPE_LIMIT", "Límite de proyectos");
      await tx.collaborationProject.createMany({ data: [{ ...scope, projectId: command.projectId }], skipDuplicates: true });
      return newest;
    }
    if (command.action === "pause" || command.action === "resume") {
      const plan = await tx.orchestrationPlan.findFirst({ where: { ...scope, id: command.planId, digest: command.digest,
        status: "APPROVED", startedAt: { not: null }, cancelledAt: null }, include: { executions: true } });
      if (!plan || digest(plan.document) !== plan.digest || !plan.executions.some(({ status }) => ["PENDING", "RUNNING"].includes(status)))
        throw failure("NOT_RUNNING", "La ejecución no admite pausa o reanudación");
      if (command.action === "resume") {
        if (!plan.pausedAt) return plan;
        if (plan.executions.some((job) => job.status === "RUNNING" || job.activeSessionId || job.consentRevokedAt || job.cancelRequestedAt))
          throw failure("RESUME_BLOCKED", "Hay una sesión pendiente de terminar o una autorización revocada");
        const document = planDocument.parse(plan.document);
        for (const job of plan.executions.filter(({ status }) => status === "PENDING")) {
          const unit = document.units.find(({ id }) => id === job.orchestrationUnitId);
          const reason = unit && await pendingAuthorization(tx, scope, document, unit, job, plan.approvedById);
          if (!unit || reason) throw failure(reason ?? "PLAN_CHANGED", "Cambió la autorización de una unidad pendiente");
        }
        for (const machineId of new Set(plan.executions.map((job) => job.machineId))) {
          if (!await tx.localMachine.count({ where: { id: machineId, status: "ACTIVE", providerPauseCode: null } }))
            throw failure("MACHINE_NOT_READY", "La pausa del proveedor requiere recuperación separada");
        }
      }
      const updated = await tx.orchestrationPlan.update({ where: { id: plan.id },
        data: command.action === "pause" ? { pausedAt: plan.pausedAt ?? new Date() } : {
          pausedAt: null, synthesis: Prisma.DbNull,
          synthesisHistory: [...z.array(z.json()).parse(plan.synthesisHistory),
            ...(plan.synthesis ? [{ digest: digest(plan.synthesis), value: plan.synthesis }] : [])],
        } });
      await consolidateOrchestration(tx, plan.id);
      return updated;
    }
    if (command.action === "propose" || command.action === "revise") {
      if (!board.task.projects.length) throw failure("SCOPE_REQUIRED", "Selecciona proyectos autorizados para el plan");
      let document;
      if (command.action === "propose") {
        const prior = newest ? planDocument.parse(newest.document).acceptance ?? [] : [];
        const requirements = new Map(prior.map(({ description, required, evidenceType }) => [description, { description, required, evidenceType }]));
        for (const item of command.request.criterionRequirements ?? []) requirements.set(item.description, item);
        document = await propose(tx, scope, board.task, { ...command.request, criterionRequirements: [...requirements.values()] });
      }
      else {
        if (!newest || newest.id !== command.planId || newest.digest !== command.digest || digest(newest.document) !== command.digest)
          throw failure("STALE_PLAN", "Parte de la última versión del plan");
        const previous = planDocument.parse(newest.document);
        const ids = new Set(command.units.flatMap(({ participantId, reviewerId }) => [participantId, reviewerId]));
        document = { ...previous, units: command.units,
          pins: selectedPins(command.units, await catalog(tx, scope, previous.projects)),
          ...(previous.proposedTeam ? { proposedTeam: previous.proposedTeam.filter(({ id }) => ids.has(id)) } : {}) };
      }
      const errors = await validateCurrent(tx, scope, document, false);
      const status = errors.length || document.uncertainties.some((issue) => issue.startsWith("Proyecto "))
        ? "INVALID" : "READY_FOR_APPROVAL";
      const plan = await tx.orchestrationPlan.create({ data: { ...scope, boardId: board.id, createdById: userId,
        document, digest: digest(document), status, version: (newest?.version ?? 0) + 1 } });
      return { ...plan, errors };
    }
    if (command.action === "cancel") {
      const plan = await tx.orchestrationPlan.findFirst({ where: { ...scope, id: command.planId, digest: command.digest, startedAt: { not: null } } });
      if (!plan) throw failure("NOT_FOUND", "Ejecución no disponible", 404);
      const now = new Date();
      await tx.collaborationExecution.updateMany({ where: { orchestrationPlanId: plan.id, status: "PENDING" },
        data: { status: "CANCELLED", cancelRequestedAt: now, completedAt: now } });
      await tx.collaborationTurn.updateMany({ where: { execution: { orchestrationPlanId: plan.id, status: "CANCELLED" }, status: "PENDING" },
        data: { status: "CANCELLED", completedAt: now } });
      await tx.collaborationExecution.updateMany({ where: { orchestrationPlanId: plan.id, status: "RUNNING" },
        data: { cancelRequestedAt: now } });
      const cancelled = await tx.orchestrationPlan.update({ where: { id: plan.id }, data: { cancelledAt: plan.cancelledAt ?? now } });
      await consolidateOrchestration(tx, plan.id);
      return cancelled;
    }
    if (!newest || newest.id !== command.planId || newest.digest !== command.digest || digest(newest.document) !== command.digest)
      throw failure("STALE_PLAN", "La versión o el digest del plan no está disponible para revisión");
    if (command.action === "approve" && newest.status === "APPROVED") return newest;
    if (newest.status !== (command.action === "start" ? "APPROVED" : "READY_FOR_APPROVAL"))
      throw failure("STALE_PLAN", "La versión o el digest del plan no está disponible para revisión");
    if (command.action === "reject") return tx.orchestrationPlan.update({ where: { id: newest.id }, data: { status: "REJECTED" } });
    const document = planDocument.parse(newest.document);
    const errors = await validateCurrent(tx, scope, document, command.action === "start");
    if (errors.length)
      throw failure("PLAN_CHANGED", "Cambió el equipo o la evidencia del plan");
    if (command.action === "start") {
      if (process.env.MAP_ORCHESTRATION_FIXTURES !== "1") throw failure("FIXTURE_EXECUTION_DISABLED", "Ejecución de fixtures deshabilitada");
      await assertFeedbackTestDatabase(tx);
      if (newest.startedAt) return newest;
      if (!newest.approvedAt || !newest.approvedById || !["READY", "IN_REVIEW"].includes(board.task.status))
        throw failure("NOT_READY", "La tarea y el plan deben estar aprobados para ejecución");
      if (!await tx.localMachine.count({ where: { id: command.machineId, status: "ACTIVE", providerPauseCode: null } }))
        throw failure("MACHINE_NOT_READY", "Máquina local no disponible");
      if (await tx.collaborationExecution.count({ where: { ...scope, OR: [{ status: { in: ["RUNNING", "PENDING"] } }, { activeSessionId: { not: null } }] } }))
        throw failure("EXECUTION_ACTIVE", "Ya hay una ejecución en el tablero");
      const anchorPayload = { title: "Plan aprobado", content: document.objective, planId: newest.id, digest: newest.digest };
      const updated = await tx.collaborationBoard.update({ where: { id: board.id }, data: { revision: { increment: 1 } } });
      if (updated.revision > 500) throw failure("BOARD_LIMIT", "Se alcanzó el límite de publicaciones");
      const anchor = await tx.collaborationEntry.create({ data: { ...scope, boardId: board.id, sequence: updated.revision,
        authorId: userId, authorType: "USER", kind: "PLAN", visibility: "SHARED", correlationId: newest.id,
        requestKey: `plan-${newest.id}`, requestDigest: digest(anchorPayload), payload: anchorPayload, evidence: [] } });
      for (const unit of document.units) {
        const [primary, ...additionalEvidence] = unit.evidence;
        const snapshot = feedbackPlan.parse({ mode: "ORCHESTRATION", targetId: anchor.id, responsibleId: unit.participantId,
          verifierId: unit.reviewerId ?? unit.participantId, evidenceId: primary!.id, evidenceDigest: primary!.digest,
          additionalEvidence, promptLimit: unit.promptLimit, unit: { id: unit.id, objective: unit.objective, criteria: unit.criteria } });
        const execution = await tx.collaborationExecution.create({ data: { ...scope, boardId: board.id, requestedById: userId,
          machineId: command.machineId, consentAt: new Date(), orchestrationPlanId: newest.id, orchestrationUnitId: unit.id,
          snapshot, snapshotDigest: digest(snapshot) } });
        await tx.collaborationTurn.create({ data: { ...scope, executionId: execution.id, participantId: unit.participantId,
          position: 0, kind: "WORK", round: 0, inputId: anchor.id } });
      }
      return tx.orchestrationPlan.update({ where: { id: newest.id }, data: { startedAt: new Date() } });
    }
    const team = document.proposedTeam ?? [];
    const count = await tx.collaborationParticipant.count({ where: scope });
    if (count + team.length > 12) throw failure("TEAM_LIMIT", "Límite de participantes");
    const live = await catalog(tx, scope, document.projects);
    for (const member of team) {
      const candidate = live.find(({ id }) => id === member.id);
      if (!candidate || candidate.assignmentId !== member.assignmentId || candidate.projectId !== member.projectId
        || candidate.manifestId !== member.manifestId || digest(candidate.snapshot) !== digest(member.snapshot))
        throw failure("TEAM_CHANGED", "Cambió el equipo propuesto");
      await tx.collaborationParticipant.create({ data: { ...scope, id: member.id, assignmentId: member.assignmentId,
        projectId: member.projectId, manifestId: member.manifestId, role: member.role, snapshot: z.json().parse(member.snapshot)! } });
    }
    return tx.orchestrationPlan.update({ where: { id: newest.id },
      data: { status: "APPROVED", approvedById: userId, approvedAt: new Date() } });
  });
}
