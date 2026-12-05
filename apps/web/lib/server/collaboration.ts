import { getPrisma, type Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { consolidateOrchestration, refreshTaskOrchestration } from "./orchestration-results.ts";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { ServiceError } from "./errors.ts";
import { key, publication, taskInput } from "./collaboration-protocol.ts";
import { conflictCommands, recordDecision, registerConflict, resolveConflict, unresolvedConflictStates } from "./collaboration-decisions.ts";
import { nativeTurn, readHistoricalTurns } from "./collaboration-turns.ts";

const missing = () => new ServiceError("NOT_FOUND", "Recurso de colaboración no disponible", 404);
const conflict = (message: string) => new ServiceError("CONFLICT", message, 409);
const commands = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), data: taskInput }).strict(),
  z.object({ action: z.literal("publish"), taskId: key, data: publication }).strict(),
  z.object({ action: z.literal("participant"), taskId: key, assignmentId: key, manifestId: key,
    role: z.enum(["SPECIALIST", "VERIFIER", "LEAD"]) }).strict(),
  z.object({ action: z.literal("transition"), taskId: key,
    status: z.enum(["READY", "IN_REVIEW", "BLOCKED", "COMPLETED", "CANCELLED", "ARCHIVED"]),
    decisionId: key.optional() }).strict(),
  z.object({ action: z.literal("cancelExecution"), taskId: key, executionId: key }).strict(),
  z.object({ action: z.literal("revokeConsent"), taskId: key, executionId: key }).strict(),
  z.object({ action: z.literal("withdrawParticipant"), taskId: key, participantId: key }).strict(),
  z.object({ action: z.literal("shareEvidence"), taskId: key, participantId: key, evidenceId: key,
    revoke: z.boolean().default(false) }).strict(),
  ...conflictCommands,
]);
const transitions: Record<string, readonly string[]> = {
  DRAFT: ["READY", "CANCELLED", "ARCHIVED"], READY: ["IN_REVIEW", "BLOCKED", "CANCELLED", "ARCHIVED"],
  IN_REVIEW: ["READY", "BLOCKED", "COMPLETED", "CANCELLED"], BLOCKED: ["READY", "CANCELLED", "ARCHIVED"],
  COMPLETED: ["ARCHIVED"], CANCELLED: ["ARCHIVED"], ARCHIVED: [],
};
const snapshotSchema = z.object({ agents: z.array(z.object({
  assignmentId: key, versionId: key, definitionId: key, slug: key, version: z.number().int(),
  digest: key, skills: z.array(z.object({ definitionId: key, versionId: key, digest: key })),
  model: z.string().nullable(),
})), delegations: z.array(z.object({ fromId: key, toId: key })) });

export async function listTasks(userId: string, workspaceId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const { role } = await requireActiveMembership(userId, workspaceId, tx);
    const tasks = await tx.collaborationTask.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 100 });
    const projects = role === "OWNER" ? await tx.project.findMany({
      where: { workspaceId, status: "ACTIVE" }, select: { id: true, name: true },
    }) : [];
    const ecosystems = role === "OWNER" ? await tx.ecosystem.findMany({
      where: { workspaceId, status: "ACTIVE" }, select: { id: true, name: true },
    }) : [];
    return { role, tasks, projects, ecosystems };
  }, { isolationLevel: "RepeatableRead" });
}

export async function collaborationMetrics(userId: string, workspaceId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const { role } = await requireActiveMembership(userId, workspaceId, tx);
    const scope = { workspaceId };
    const visible = { ...scope, ...(role === "OWNER" ? {} : { visibility: "SHARED" }) };
    const statuses = await tx.collaborationTask.groupBy({ by: ["status"], where: scope, _count: true });
    return {
      "Tareas registradas": statuses.reduce((sum, item) => sum + item._count, 0),
      Pendientes: statuses.filter(({ status }) => status === "DRAFT" || status === "READY").reduce((sum, item) => sum + item._count, 0),
      "En revisión": statuses.find(({ status }) => status === "IN_REVIEW")?._count ?? 0,
      Bloqueadas: statuses.find(({ status }) => status === "BLOCKED")?._count ?? 0,
      Blackboards: await tx.collaborationBoard.count({ where: scope }),
      Publicaciones: await tx.collaborationEntry.count({ where: visible }),
      Revisiones: await tx.collaborationEntry.count({ where: { ...visible, kind: "REVIEW_RESULT" } }),
      Participantes: await tx.collaborationParticipant.count({ where: scope }),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function getTask(userId: string, workspaceId: string, taskId: string, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const { role } = await requireActiveMembership(userId, workspaceId, tx);
    const task = await tx.collaborationTask.findUnique({ where: { workspaceId_id: { workspaceId, id: taskId } },
      include: { ecosystem: { select: { name: true } }, projects: {
        include: { project: { select: { name: true, status: true } }, participants: true },
      }, blackboard: true } });
    if (!task?.blackboard) throw missing();
    const entries = await tx.collaborationEntry.findMany({
      where: { workspaceId, taskId, ...(role === "OWNER" ? {} : { visibility: "SHARED" }) },
      orderBy: { sequence: "asc" }, take: 500, include: { recipients: { select: { participantId: true } } },
    });
    const projectIds = task.projects.map(({ projectId }) => projectId);
    const assignments = role === "OWNER" ? await tx.specialistAssignment.findMany({
      where: { workspaceId, projectId: { in: projectIds }, enabled: true, version: { definition: { status: "ACTIVE" } } },
      select: { id: true, projectId: true, version: { select: { version: true, definition: { select: { slug: true } } } } },
    }) : [];
    const manifests = role === "OWNER" ? await tx.teamManifest.findMany({
      where: { workspaceId, projectId: { in: projectIds } }, select: { id: true, projectId: true, digest: true },
      orderBy: { createdAt: "desc" }, take: 100,
    }) : [];
    const executions = await tx.collaborationExecution.findMany({ where: { workspaceId, taskId }, orderBy: { createdAt: "desc" },
      select: { id: true, status: true, errorCode: true, checkpoint: true, modelRequestCount: true, createdAt: true, completedAt: true } });
    const scope = { workspaceId, taskId };
    const reviews = await tx.collaborationReview.findMany({ where: { ...scope, original: { visibility: "SHARED" } } });
    const conflicts = await tx.collaborationConflict.findMany({ where: scope });
    const decisions = await tx.collaborationDecision.findMany({ where: scope });
    const native = await tx.collaborationTurn.findMany({ where: scope, orderBy: [{ executionId: "asc" }, { position: "asc" }],
      select: { id: true, executionId: true, participantId: true, reviewId: true, conflictId: true, status: true,
        kind: true, round: true, inputId: true, resultId: true, dependencyId: true, attempt: true,
        sessionId: true, model: true, errorCode: true, interruption: true, startedAt: true, completedAt: true, contextDigest: true } });
    const participants = task.projects.flatMap((project) => project.participants);
    const turns = [...native.map((turn) => nativeTurn(turn, participants)),
      ...executions.filter(({ id }) => !native.some(({ executionId }) => executionId === id))
        .flatMap((execution) => readHistoricalTurns(execution, entries, participants).turns)];
    const evidenceShares = role === "OWNER" ? await tx.collaborationEvidenceShare.findMany({ where: scope }) : [];
    return { task, role, entries, assignments, manifests, executions, reviews, conflicts, decisions, turns, evidenceShares };
  }, { isolationLevel: "RepeatableRead" });
}

async function resolveEvidence(tx: Prisma.TransactionClient, workspaceId: string, ecosystemId: string | null,
  projectIds: string[], references: z.output<typeof publication>["evidence"]) {
  const resolved = [];
  for (const ref of references) {
    if (ref.type === "PROJECT_EVIDENCE") {
      const row = await tx.projectAnalysisEvidence.findFirst({
        where: { id: ref.id, analysis: { workspaceId, projectId: { in: projectIds }, status: { in: ["COMPLETED", "PARTIAL"] },
          project: { status: "ACTIVE", analysisStatus: { not: "OUTDATED" } } } },
        select: { id: true, digest: true, kind: true, analysis: { select: { id: true, version: true, projectId: true } } },
      });
      if (!row) throw missing();
      const latest = await tx.projectAnalysis.findFirst({
        where: { workspaceId, projectId: row.analysis.projectId, status: { in: ["COMPLETED", "PARTIAL"] } },
        orderBy: { version: "desc" }, select: { id: true },
      });
      if (latest?.id !== row.analysis.id) throw conflict("La evidencia pertenece a una versión obsoleta");
      resolved.push({ type: ref.type, ...row });
    } else {
      if (!ecosystemId) throw missing();
      const report = await tx.ecosystemAnalysis.findFirst({
        where: { id: ref.id, workspaceId, ecosystemId, status: { in: ["COMPLETED", "PARTIAL"] }, ecosystem: { status: "ACTIVE" } },
        select: { id: true, graphVersion: true, snapshot: true, result: true, ecosystem: { select: { graphVersion: true } } },
      });
      if (!report) throw missing();
      const graphVersion = z.object({ outputGraphVersion: z.number().int() }).safeParse(report.result).data?.outputGraphVersion
        ?? report.graphVersion;
      if (graphVersion !== report.ecosystem.graphVersion) throw conflict("Versión de grafo obsoleta");
      resolved.push({ type: ref.type, id: report.id, graphVersion, digest: digest([report.snapshot, report.result]) });
    }
  }
  return resolved;
}

export async function changeTask(userId: string, workspaceId: string, raw: unknown, db = getPrisma()) {
  const command = commands.parse(raw);
  return db.$transaction(async (tx) => {
    await requireWorkspaceOwner(userId, workspaceId, tx);
    async function shareEvidence(shareCommand: Extract<typeof command, { action: "shareEvidence" }>,
      tenant: { workspaceId: string; taskId: string }, board: { closedAt: Date | null }, projectIds: string[]) {
      const command = shareCommand;
      const { taskId } = tenant;
      const where = { taskId_participantId_evidenceId: { taskId, participantId: command.participantId, evidenceId: command.evidenceId } };
      if (command.revoke) {
        const share = await tx.collaborationEvidenceShare.findUnique({ where });
        if (!share || share.workspaceId !== workspaceId) throw missing();
        return tx.collaborationEvidenceShare.update({ where, data: { revokedAt: share.revokedAt ?? new Date() } });
      }
      if (board.closedAt) throw conflict("Blackboard cerrado");
      const recipient = await tx.collaborationParticipant.findFirst({ where: { ...tenant, id: command.participantId,
        withdrawnAt: null, assignment: { enabled: true, project: { status: "ACTIVE" } } } });
      const [evidence] = await resolveEvidence(tx, workspaceId, null, projectIds,
        [{ id: command.evidenceId, type: "PROJECT_EVIDENCE" }]);
      if (!recipient || !evidence || !("analysis" in evidence) || recipient.projectId === evidence.analysis.projectId) throw missing();
      const existing = await tx.collaborationEvidenceShare.findUnique({ where });
      if (existing?.revokedAt) throw conflict("Una autorización revocada requiere una nueva referencia");
      return existing ?? tx.collaborationEvidenceShare.create({ data: { ...tenant, sourceProjectId: evidence.analysis.projectId,
        participantId: recipient.id, evidenceId: evidence.id, digest: evidence.digest, authorizedById: userId } });
    }
    if (command.action === "create") {
      const { projectIds, ecosystemId, ...data } = command.data;
      if (await tx.project.count({ where: { workspaceId, id: { in: projectIds }, status: "ACTIVE" } }) !== projectIds.length) throw missing();
      if (ecosystemId && !await tx.ecosystem.count({ where: { id: ecosystemId, workspaceId, status: "ACTIVE" } })) throw missing();
      const task = await tx.collaborationTask.create({ data: { workspaceId, ecosystemId: ecosystemId ?? null, createdById: userId, ...data } });
      await tx.collaborationProject.createMany({ data: projectIds.map((projectId) => ({ taskId: task.id, projectId, workspaceId })) });
      await tx.collaborationBoard.create({ data: { workspaceId, taskId: task.id } });
      return task;
    }
    const taskId = command.taskId;
    const tenant = { workspaceId, taskId };
    await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE "workspaceId" = ${workspaceId} AND id = ${taskId} FOR UPDATE`;
    const task = await tx.collaborationTask.findUnique({ where: { workspaceId_id: { workspaceId, id: taskId } },
      include: { blackboard: true, projects: { select: { projectId: true } } } });
    if (!task?.blackboard) throw missing();
    const board = task.blackboard;
    const scope = { ...tenant, boardId: board.id };
    await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${workspaceId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "workspaceMembership" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${userId} FOR SHARE`;
    await requireWorkspaceOwner(userId, workspaceId, tx);
    if (command.action === "shareEvidence") {
      const share = await shareEvidence(command, tenant, board, task.projects.map(({ projectId }) => projectId));
      await refreshTaskOrchestration(tx, tenant);
      return share;
    }
    if (command.action === "withdrawParticipant") {
      if (!await tx.collaborationParticipant.updateMany({ where: { ...tenant, id: command.participantId },
        data: { withdrawnAt: new Date() } }).then(({ count }) => count)) throw missing();
      await refreshTaskOrchestration(tx, tenant);
      return { id: command.participantId };
    }
    if (command.action === "revokeConsent") {
      const execution = await tx.collaborationExecution.findFirst({ where: { ...tenant, id: command.executionId } });
      if (!execution) throw missing();
      if (!execution.consentRevokedAt) await tx.collaborationExecution.update({ where: { id: execution.id },
        data: { consentRevokedAt: new Date() } });
      if (execution.orchestrationPlanId) await consolidateOrchestration(tx, execution.orchestrationPlanId);
      return { id: execution.id };
    }
    if (command.action === "registerConflict" || command.action === "resolveConflict") {
      if (board.closedAt) throw conflict("Blackboard cerrado");
      const result = await (command.action === "registerConflict" ? registerConflict(tx, scope, command) : resolveConflict(tx, scope, userId, command));
      await refreshTaskOrchestration(tx, tenant);
      return result;
    }
    if (command.action === "cancelExecution") {
      await tx.$queryRaw`SELECT id FROM "collaborationExecution" WHERE id = ${command.executionId}
        AND "workspaceId" = ${workspaceId} AND "taskId" = ${taskId} FOR UPDATE`;
      const execution = await tx.collaborationExecution.findFirst({ where: { ...tenant, id: command.executionId } });
      if (!execution) throw missing();
      if (execution.cancelRequestedAt || execution.status === "CANCELLED") return { id: execution.id, status: execution.status };
      if (execution.status !== "RUNNING" && execution.status !== "PENDING") throw conflict("La ejecución ya terminó");
      if (execution.status === "PENDING") {
        await tx.collaborationTurn.updateMany({ where: { ...tenant, executionId: execution.id, status: "PENDING" },
          data: { status: "CANCELLED", completedAt: new Date() } });
        await tx.collaborationReview.updateMany({ where: { ...tenant, turns: { some: { executionId: execution.id, status: "CANCELLED" } } },
          data: { status: "CANCELLED" } });
      }
      const cancelled = await tx.collaborationExecution.update({
        where: { id: execution.id }, data: { cancelRequestedAt: new Date(),
          ...(execution.status === "PENDING" ? { status: "CANCELLED", completedAt: new Date() } : {}) },
        select: { id: true, status: true },
      });
      if (execution.orchestrationPlanId) await consolidateOrchestration(tx, execution.orchestrationPlanId);
      return cancelled;
    }
    if (command.action === "transition") {
      if (!transitions[task.status]?.includes(command.status)) throw conflict("Transición de tarea no permitida");
      if (command.status === "COMPLETED") {
        const plan = await tx.orchestrationPlan.findFirst({ where: tenant, orderBy: { version: "desc" } });
        if (plan && z.object({ acceptance: z.array(z.unknown()) }).safeParse(plan.document).success) {
          await consolidateOrchestration(tx, plan.id);
          const current = await tx.orchestrationPlan.findUniqueOrThrow({ where: { id: plan.id } });
          if (!z.object({ outcome: z.literal("COMPLETED"), provisional: z.literal(false) }).safeParse(current.synthesis).success)
            throw conflict("El plan vigente tiene unidades o criterios obligatorios pendientes");
        }
        const decision = await tx.collaborationEntry.findFirst({
          where: { ...tenant, id: command.decisionId ?? "", kind: "DECISION", authorType: "USER", authorId: userId },
        });
        if (!decision) throw conflict("La finalización requiere una decisión humana explícita sobre los criterios");
        const structured = z.object({ decision: z.object({ scopeKey: key }) }).safeParse(decision.payload);
        if (structured.success && (!await tx.collaborationDecision.count({ where: { ...scope, entryId: decision.id } })
          || await tx.collaborationConflict.count({ where: { ...scope, scopeKey: structured.data.decision.scopeKey,
            status: { in: unresolvedConflictStates } } }))) throw conflict("La decisión no está vigente o tiene un conflicto abierto");
        const accepted = z.object({ replyToId: z.string().nullable() }).parse(decision);
        if (!accepted.replyToId || !await tx.collaborationEntry.count({ where: { ...tenant, id: accepted.replyToId, kind: "FINAL_RESULT" } }))
          throw conflict("La decisión debe referenciar un resultado final");
      }
      if (["ARCHIVED", "CANCELLED", "COMPLETED"].includes(command.status) && !board.closedAt)
        await tx.collaborationBoard.update({ where: { id: board.id }, data: { closedAt: new Date() } });
      return tx.collaborationTask.update({ where: { id: taskId }, data: {
        status: command.status, ...(command.status === "ARCHIVED" ? { archivedAt: new Date() } : {}),
      } });
    }
    if (command.action === "participant") {
      if (task.status !== "DRAFT") throw conflict("Los participantes se fijan en borrador");
      const assignment = await tx.specialistAssignment.findFirst({ where: {
        id: command.assignmentId, workspaceId, projectId: { in: task.projects.map(({ projectId }) => projectId) },
        enabled: true, project: { status: "ACTIVE" }, version: { published: true, definition: { status: "ACTIVE" } },
      }, include: { skills: { where: { enabled: true } } } });
      if (!assignment) throw missing();
      const manifest = await tx.teamManifest.findFirst({ where: { id: command.manifestId, workspaceId, projectId: assignment.projectId } });
      if (!manifest || digest(manifest.document) !== manifest.digest) throw missing();
      const snapshot = snapshotSchema.parse(manifest.document);
      const agent = snapshot.agents.find((item) => item.assignmentId === assignment.id && item.versionId === assignment.versionId);
      if (!agent || agent.skills.length !== assignment.skills.length || agent.skills.some((pin) => !assignment.skills.some(
        ({ definitionId, versionId }) => definitionId === pin.definitionId && versionId === pin.versionId))) throw conflict("Manifiesto obsoleto");
      const existing = await tx.collaborationParticipant.findUnique({
        where: { taskId_assignmentId: { taskId, assignmentId: assignment.id } },
      });
      if (existing) {
        if (existing.role !== command.role || existing.manifestId !== manifest.id) throw conflict("El participante ya tiene una configuración fija");
        return existing;
      }
      if (await tx.collaborationParticipant.count({ where: tenant }) >= 12) throw conflict("Límite de participantes");
      return tx.collaborationParticipant.create({ data: { ...tenant, projectId: assignment.projectId,
        manifestId: manifest.id, assignmentId: assignment.id, role: command.role,
        snapshot: { ...agent, manifestDigest: manifest.digest, delegations: snapshot.delegations, effectivePermissions: [] } } });
    }
    const input = command.data;
    const requestDigest = digest(input);
    const previous = await tx.collaborationEntry.findUnique({ where: { boardId_authorId_requestKey: {
      boardId: board.id, authorId: userId, requestKey: input.requestKey,
    } } });
    if (previous) {
      if (previous.requestDigest !== requestDigest) throw conflict("Clave idempotente usada con otro contenido");
      return previous;
    }
    if (board.closedAt || board.revision >= 500) throw conflict("Blackboard cerrado o límite de publicaciones alcanzado");
    const parent = input.replyToId ? await tx.collaborationEntry.findUnique({
      where: { workspaceId_taskId_id: { ...tenant, id: input.replyToId } }, include: { recipients: true },
    }) : null;
    if (input.replyToId && !parent) throw missing();
    if (parent && ((parent.visibility === "OWNER" && input.visibility !== "OWNER")
      || (parent.visibility === "DIRECTED" && (input.visibility === "SHARED"
        || input.recipients.some((id) => !parent.recipients.some(({ participantId }) => participantId === id))))))
      throw conflict("La respuesta no puede ampliar la audiencia");
    if (input.kind === "REVIEW_RESULT") throw conflict("Un resultado técnico exige una ejecución con verificador independiente");
    if (input.kind === "DELEGATION_REQUEST" && task.pattern !== "HIERARCHICAL") throw conflict("Este patrón no admite solicitudes de delegación");
    if (input.kind === "ANSWER" && parent?.kind !== "QUESTION") throw conflict("La respuesta requiere una pregunta");
    if (input.kind === "CORRECTION_REQUEST" && parent?.kind !== "REVIEW_RESULT") throw conflict("La corrección requiere una revisión");
    if (input.correction || input.kind === "CORRECTION_REQUEST") {
      const corrections = await tx.collaborationEntry.count({ where: {
        ...tenant, correlationId: parent?.correlationId ?? "", kind: "CORRECTION_REQUEST",
      } });
      if ((input.kind === "CORRECTION_REQUEST" && corrections >= 2)
        || (input.correction && parent?.kind !== "CORRECTION_REQUEST")) throw conflict("Límite o referencia de corrección incompatible");
    }
    const projectIds = task.projects.map(({ projectId }) => projectId);
    const recipients = await tx.collaborationParticipant.findMany({
      where: { ...tenant, id: { in: input.recipients }, withdrawnAt: null, assignment: { enabled: true, version: { definition: { status: "ACTIVE" } } } },
      select: { id: true, projectId: true },
    });
    if (recipients.length !== input.recipients.length) throw missing();
    const evidence = await resolveEvidence(tx, workspaceId, task.ecosystemId, projectIds, input.evidence);
    if (recipients.some(({ projectId }) => evidence.some((item) => !("analysis" in item) || item.analysis.projectId !== projectId)))
      throw conflict("Evidencia fuera del alcance del destinatario");
    const result = await tx.collaborationBoard.update({ where: { id: board.id }, data: { revision: { increment: 1 } } });
    const entry = await tx.collaborationEntry.create({ data: {
      ...tenant, boardId: board.id, sequence: result.revision, authorType: "USER", authorId: userId,
      kind: input.kind, visibility: input.visibility, replyToId: parent?.id ?? null,
      correlationId: parent?.correlationId ?? randomUUID(), requestKey: input.requestKey, requestDigest,
      payload: { title: input.title, content: input.content, certainty: input.certainty ?? null, correction: input.correction ?? null,
        ...(input.decision ? { decision: input.decision } : {}) },
      evidence,
    } });
    await tx.collaborationRecipient.createMany({ data: recipients.map(({ id }) => ({ ...tenant, entryId: entry.id, participantId: id })) });
    if (input.kind === "DECISION" && input.decision) await recordDecision(tx, scope, entry.id, input.decision);
    return entry;
  });
}
