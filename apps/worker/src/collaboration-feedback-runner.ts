import { fileURLToPath } from "node:url";
import { z } from "zod";
import { getPrisma, type Prisma } from "@multi-agent-platform/database";
import { compileTeam, digest } from "@multi-agent-platform/core/specialist-compiler";
import { writeSpecialistSandbox } from "@multi-agent-platform/core/specialist-sandbox";
import { assertAnalyzerFixturePath, hasSensitivePattern } from "@multi-agent-platform/project-analyzer";
import type { ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { buildCollaborationContext, key } from "../../web/lib/server/collaboration-protocol.ts";
import { assertFeedbackTestDatabase, conflictAnswer, correctionAnswer, feedbackPlan, reviewAnswer } from "../../web/lib/server/collaboration-feedback.ts";
import { conflictMembers, decisionScope, hasDecisionDependencyBlock } from "../../web/lib/server/collaboration-decisions.ts";
import { readCollaborationEvidence, readEcosystemContext } from "../../web/lib/server/collaboration-evidence.ts";
import { turnReadiness } from "../../web/lib/server/collaboration-turns.ts";
import { planDocument } from "../../web/lib/server/orchestration-plan.ts";
import { criterionEvaluations, validateAssessments, type Criterion } from "../../web/lib/server/orchestration-criteria.ts";
import { consolidateOrchestration } from "../../web/lib/server/orchestration-results.ts";
import { recordProviderPause } from "../../../packages/database/src/provider-management.ts";
import { stopOwnedSession } from "./analysis-runner.js";
import type { ClaimedAnalysis } from "./queue.js";

const pinSchema = z.object({ versionId: key, definitionId: key, slug: key, model: key.nullable(),
  digest: key, manifestDigest: key, effectivePermissions: z.tuple([]),
  skills: z.array(z.object({ versionId: key, definitionId: key, digest: key })) });
const runtime = fileURLToPath(new URL("../../../sandbox/analyzer-runtime", import.meta.url));
const json = z.array(z.json());
const workAnswer = z.object({ content: z.string().trim().min(8).max(700), evidenceId: key,
  certainty: z.enum(["OBSERVATION", "INFERENCE", "PROPOSAL", "LIMITATION"]),
  request: z.object({ unitId: key, kind: z.enum(["QUESTION", "DELEGATION_REQUEST"]), content: z.string().trim().min(8).max(300) }).strict().optional(),
}).strict();
const orchestrationReview = reviewAnswer.safeExtend({ evaluations: criterionEvaluations.optional() });

export async function runFeedback(input: { claim: ClaimedAnalysis; machineId: string; engine?: ExecutionEngine;
  database: ReturnType<typeof getPrisma> }) {
  const { claim, machineId, engine, database: db } = input;
  await assertFeedbackTestDatabase(db);
  const owned = () => ({ id: claim.id, status: "RUNNING" as const, leaseToken: claim.leaseToken,
    leaseExpiresAt: { gt: new Date() } });
  const job = await db.collaborationExecution.findFirst({ where: owned(), include: { board: { include: { task: true } } } });
  if (!job || job.machineId !== machineId) return;
  const plan = feedbackPlan.parse(job.snapshot);
  const orchestration = plan.mode === "ORCHESTRATION";
  const scope = { workspaceId: job.workspaceId, taskId: job.taskId };
  const evidencePins = [{ id: plan.evidenceId, digest: plan.evidenceDigest }, ...plan.additionalEvidence ?? []]
    .sort((left, right) => left.id.localeCompare(right.id));
  let active = job.activeSessionId;
  let turnId: string | undefined;
  let interrupted = false;
  let unsentReservation: string | null = null;
  let invoking = false;

  async function orchestrationInputs(tx: Prisma.TransactionClient, workTurn: boolean, lock = false) {
    if (!orchestration) return { inputs: [] as string[], requests: [] as { unitId: string; kind: "QUESTION" | "DELEGATION_REQUEST"; objective: string }[],
      answer: null as string | null, criteria: [] as Criterion[], planDigest: null as string | null,
      decisions: [] as { scopeKey: string; entryId: string }[] };
    const parent = await tx.orchestrationPlan.findFirst({ where: { ...scope, id: job!.orchestrationPlanId ?? "",
      status: "APPROVED", startedAt: { not: null }, cancelledAt: null }, include: { executions: true } });
    if (!parent || digest(parent.document) !== parent.digest || !parent.approvedAt || !parent.approvedById) throw new Error("PLAN_CHANGED");
    if (parent.approvedById !== job!.requestedById) {
      if (lock) await tx.$queryRaw`SELECT "userId" FROM "workspaceMembership"
        WHERE "workspaceId" = ${scope.workspaceId} AND "userId" = ${parent.approvedById} FOR SHARE`;
      if (!await tx.workspaceMembership.count({ where: { workspaceId: scope.workspaceId, userId: parent.approvedById,
        status: "ACTIVE", role: "OWNER" } })) throw new Error("AUTHORIZATION_REVOKED");
    }
    const document = planDocument.parse(parent.document);
    const graph = z.object({ ecosystemId: key, graphVersion: z.number().int() }).safeParse(document.inferredScope);
    if (graph.success) {
      if (lock) await tx.$queryRaw`SELECT id FROM "ecosystem" WHERE id = ${graph.data.ecosystemId} FOR SHARE`;
      if (!await tx.ecosystem.count({ where: { workspaceId: scope.workspaceId, id: graph.data.ecosystemId,
        graphVersion: graph.data.graphVersion, status: "ACTIVE" } })) throw new Error("SCOPE_CHANGED");
    }
    const unit = document.units.find((item) => item.id === job!.orchestrationUnitId);
    if (!unit || unit.id !== plan.unit?.id || unit.promptLimit !== plan.promptLimit || unit.participantId !== plan.responsibleId
      || unit.objective !== plan.unit.objective || digest(unit.criteria) !== digest(plan.unit.criteria)
      || (unit.reviewerId ?? unit.participantId) !== plan.verifierId
      || digest(unit.evidence.map(({ id, digest }) => ({ id, digest })).sort((a, b) => a.id.localeCompare(b.id))) !== digest(evidencePins))
      throw new Error("PLAN_CHANGED");
    for (const key of unit.decisionKeys) if (await hasDecisionDependencyBlock(tx, { ...scope, boardId: job!.boardId }, key))
      throw new Error("UNRESOLVED_DECISION");
    const actors = [unit.participantId, ...(unit.reviewerId ? [unit.reviewerId] : [])];
    if (lock) await tx.$queryRaw`SELECT id FROM "collaborationParticipant" WHERE "workspaceId" = ${scope.workspaceId}
      AND "taskId" = ${scope.taskId} AND id = ANY(${actors}::text[]) ORDER BY id FOR SHARE`;
    const participants = await tx.collaborationParticipant.findMany({ where: { ...scope,
      id: { in: actors }, withdrawnAt: null,
      assignment: { enabled: true, project: { status: "ACTIVE" }, version: { definition: { status: "ACTIVE" } } } } });
    if (participants.length !== (unit.reviewerId ? 2 : 1) || participants.some(({ id, snapshot }) =>
      document.pins.find((pin) => pin.id === id)?.snapshotDigest !== digest(snapshot))) throw new Error("PARTICIPANT_REVOKED");
    const inputs: string[] = [];
    for (const dependency of unit.dependencies) {
      const completed = parent.executions.find((item) => item.orchestrationUnitId === dependency && item.status === "COMPLETED");
      if (!completed) throw new Error("DEPENDENCY_UNAVAILABLE");
      const accepted = await tx.collaborationTurn.findFirst({ where: { ...scope, executionId: completed.id, status: "COMPLETED",
        kind: { in: ["WORK", "CORRECT"] } }, orderBy: { position: "desc" }, select: { resultId: true } });
      if (!accepted?.resultId) throw new Error("DEPENDENCY_UNAVAILABLE");
      inputs.push(accepted.resultId);
      // La revisión es una entrada adicional con identidad propia.
      const verification = await tx.collaborationTurn.findFirst({ where: { ...scope, executionId: completed.id,
        kind: "VERIFY", status: "COMPLETED" }, orderBy: { position: "desc" }, select: { resultId: true } });
      if (verification?.resultId) inputs.push(verification.resultId);
    }
    const predecessor = unit.delegateFrom ?? unit.answerTo;
    let answer: string | null = null;
    if (predecessor) {
      const source = parent.executions.find(({ orchestrationUnitId }) => orchestrationUnitId === predecessor);
      const kind = unit.delegateFrom ? "DELEGATION_REQUEST" : "QUESTION";
      const request = source && await tx.collaborationEntry.findFirst({ where: { ...scope, executionId: source.id, kind,
        payload: { path: ["requestedUnitId"], equals: unit.id }, recipients: { some: { participantId: unit.participantId } } },
      select: { id: true, participantId: true } });
      if (!request) throw new Error("REQUEST_NOT_AUTHORIZED");
      if (unit.delegateFrom) {
        const from = await tx.collaborationParticipant.findFirst({ where: { ...scope, id: request.participantId ?? "", withdrawnAt: null,
          assignment: { enabled: true } } });
        const to = participants.find(({ id }) => id === unit.participantId);
        if (lock && from && to) await tx.$queryRaw`SELECT id FROM "specialistDelegation"
          WHERE "workspaceId" = ${scope.workspaceId} AND "projectId" = ${to.projectId}
          AND "fromId" = ${from.assignmentId} AND "toId" = ${to.assignmentId} FOR SHARE`;
        if (!from || !to || from.projectId !== to.projectId || !await tx.specialistDelegation.count({ where: {
          workspaceId: scope.workspaceId, projectId: to.projectId, fromId: from.assignmentId, toId: to.assignmentId, enabled: true,
        } })) throw new Error("DELEGATION_REVOKED");
      }
      if (unit.answerTo) answer = request.id;
      if (workTurn) inputs.push(request.id);
    }
    const requests = document.units.flatMap((target) => {
      const kind = target.delegateFrom === unit.id ? "DELEGATION_REQUEST" as const : target.answerTo === unit.id ? "QUESTION" as const : null;
      return kind ? [{ unitId: target.id, kind, objective: target.objective }] : [];
    });
    const criteria = (document.acceptance ?? []).filter(({ description }) => unit.criteria.includes(description));
    const decisions = criteria.length ? await tx.collaborationDecision.findMany({ where: { ...scope, boardId: job!.boardId,
      scopeKey: { in: unit.decisionKeys } }, select: { scopeKey: true, entryId: true }, orderBy: { scopeKey: "asc" } }) : [];
    return { inputs: [...new Set([...inputs, ...decisions.map(({ entryId }) => entryId)])], requests, answer,
      criteria, planDigest: parent.digest, decisions };
  }

  async function authorize(tx: Prisma.TransactionClient, participantId: string, lock = false) {
    let participant = await tx.collaborationParticipant.findFirstOrThrow({ where: { ...scope, id: participantId },
      include: { manifest: true } });
    const pin = pinSchema.safeParse(participant.snapshot).data;
    if (!pin) throw new Error("PARTICIPANT_REVOKED");
    if (lock) {
      // FOR SHARE entra en conflicto con los UPDATE/DELETE de autorización.
      await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${scope.taskId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${scope.workspaceId} FOR SHARE`;
      await tx.$queryRaw`SELECT "userId" FROM "workspaceMembership" WHERE "workspaceId" = ${scope.workspaceId} AND "userId" = ${job!.requestedById} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "project" WHERE id = ${participant.projectId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "specialistAssignment" WHERE id = ${participant.assignmentId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "specialistDefinition" WHERE id = ${pin.definitionId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "specialistVersion" WHERE id = ${pin.versionId} FOR SHARE`;
      if (orchestration) for (const skill of [...pin.skills].sort((a, b) => a.definitionId.localeCompare(b.definitionId))) {
        await tx.$queryRaw`SELECT id FROM "specialistSkillLink" WHERE "assignmentId" = ${participant.assignmentId}
          AND "definitionId" = ${skill.definitionId} FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM "specialistDefinition" WHERE id = ${skill.definitionId} FOR SHARE`;
      }
      await tx.$queryRaw`SELECT id FROM "collaborationParticipant" WHERE id = ${participant.id} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "localMachine" WHERE id = ${machineId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "collaborationExecution" WHERE id = ${claim.id} FOR UPDATE`;
      const locked = await tx.collaborationParticipant.findFirstOrThrow({ where: { ...scope, id: participantId }, include: { manifest: true } });
      if (digest(locked.snapshot) !== digest(participant.snapshot) || locked.assignmentId !== participant.assignmentId
        || locked.projectId !== participant.projectId) throw new Error("PARTICIPANT_REVOKED");
      participant = locked;
    }
    const current = await tx.collaborationExecution.findFirst({ where: { ...owned(), cancelRequestedAt: null, consentRevokedAt: null,
      machine: { status: "ACTIVE" }, board: { closedAt: null,
        task: { status: { in: ["READY", "IN_REVIEW"] }, workspace: { status: "ACTIVE" } } } }, include: { machine: true } });
    if (!current || participant.withdrawnAt || !await tx.workspaceMembership.count({ where: {
      workspaceId: scope.workspaceId, userId: job!.requestedById, role: "OWNER", status: "ACTIVE",
    } })) throw new Error("AUTHORIZATION_REVOKED");
    if (current.machine.providerPauseCode) throw new Error("ENGINE_PAUSED");
    if (!await tx.project.count({ where: { id: participant.projectId, workspaceId: scope.workspaceId, status: "ACTIVE" } }))
      throw new Error("ACCESS_REVOKED");
    const assignment = await tx.specialistAssignment.count({ where: { id: participant.assignmentId,
      workspaceId: scope.workspaceId, projectId: participant.projectId, definitionId: pin.definitionId, enabled: true } });
    const version = await tx.specialistVersion.findFirst({ where: { id: pin.versionId,
      definitionId: pin.definitionId, published: true, definition: { status: "ACTIVE" } } });
    if (!assignment || !version || version.digest !== pin.digest || participant.manifest.digest !== pin.manifestDigest
      || digest(participant.manifest.document) !== pin.manifestDigest) throw new Error("PARTICIPANT_REVOKED");
    const skills = [];
    if (orchestration) for (const skill of pin.skills) {
      const link = await tx.specialistSkillLink.findFirst({ where: { assignmentId: participant.assignmentId,
        definitionId: skill.definitionId, enabled: true } });
      const pinned = await tx.specialistVersion.findFirst({ where: { id: skill.versionId, definitionId: skill.definitionId, published: true,
        digest: skill.digest, definition: { status: "ACTIVE", kind: "SKILL" } }, include: { definition: true } });
      if (!link || !pinned) throw new Error("SKILL_REVOKED");
      const content = z.object({ name: z.string(), description: z.string(), instructions: z.string() }).parse(pinned.content);
      skills.push({ ...content, slug: pinned.definition.slug, digest: skill.digest });
    }
    const evidences = [];
    for (const evidence of evidencePins) evidences.push(await readCollaborationEvidence(tx, scope, evidence, participant, machineId, lock, assertAnalyzerFixturePath));
    const ecosystem = [];
    for (const report of plan.ecosystemReports ?? []) {
      const ecosystemId = job!.board.task.ecosystemId;
      if (!ecosystemId) throw new Error("INSUFFICIENT_EVIDENCE");
      ecosystem.push(await readEcosystemContext(tx, scope, ecosystemId, report, evidences, lock));
    }
    return { current, participant, pin, version, evidences, ecosystem, skills };
  }

  try {
    if (active) {
      if (!engine) throw new Error("INTERRUPTION_UNCONFIRMED");
      const affected = await db.collaborationTurn.findFirst({ where: { ...scope, executionId: job.id, sessionId: active,
        status: { in: ["RUNNING", "BLOCKED"] } }, select: { id: true, errorCode: true } });
      turnId = affected?.id;
      await stopOwnedSession(engine, active).catch(() => { throw new Error("INTERRUPTION_UNCONFIRMED"); });
      interrupted = true;
      await db.$transaction(async (tx) => {
        if (!await tx.collaborationExecution.updateMany({ where: owned(), data: { activeSessionId: null } }).then(({ count }) => count))
          throw new Error("LEASE_LOST");
        await tx.collaborationTurn.updateMany({ where: { executionId: job.id, sessionId: active, status: { in: ["RUNNING", "BLOCKED"] } },
          data: { status: "PENDING", leaseToken: null, interruption: "CONFIRMED" } });
      });
      active = null;
      // Un rechazo explícito del proveedor puede recuperarse únicamente con
      // autorización individual. El resultado sin respuesta sigue incierto.
      if (affected?.errorCode === "PROVIDER_401" || affected?.errorCode === "PROVIDER_429") {
        throw new Error(affected.errorCode);
      }
      throw new Error("MODEL_OUTCOME_UNCERTAIN");
    }
    if (!engine?.resolveModel || digest(plan) !== job.snapshotDigest) throw new Error("INPUT_INVALID");
    for (;;) {
      const turn = await db.collaborationTurn.findFirst({ where: { ...scope, executionId: job.id, status: "PENDING" },
        orderBy: { position: "asc" }, include: { dependency: true, input: true, review: { include: { original: true } }, conflict: true } });
      if (!turn) {
        const unaccepted = orchestration && await db.collaborationReview.count({ where: { turns: { some: { executionId: job.id } },
          status: { not: "APPROVED" } } });
        const completed = await db.$transaction(async (tx) => {
          if (orchestration) await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${scope.taskId} FOR UPDATE`;
          const updated = await tx.collaborationExecution.updateMany({ where: { ...owned(), cancelRequestedAt: null, consentRevokedAt: null },
            data: { status: unaccepted ? "BLOCKED" : "COMPLETED", ...(unaccepted ? { errorCode: "REVIEW_NOT_APPROVED" } : {}),
              completedAt: new Date(), leaseToken: null, leaseExpiresAt: null } });
          if (updated.count && job.orchestrationPlanId) await consolidateOrchestration(tx, job.orchestrationPlanId);
          return updated;
        });
        if (!completed.count) throw new Error("AUTHORIZATION_REVOKED");
        return;
      }
      turnId = turn.id;
      invoking = false;
      const readiness = turnReadiness({ ...turn, dependencyStatus: turn.dependency?.status ?? null });
      if (readiness !== "READY") throw new Error(readiness);
      const authorized = await authorize(db, turn.participantId);
      const { current, participant, pin, version, evidences, ecosystem, skills } = authorized;
      const evidence = evidences.find(({ id }) => id === plan.evidenceId)!;
      if (current.modelRequestCount >= plan.promptLimit) throw new Error("MODEL_REQUEST_LIMIT");
      const conflict = turn.conflict;
      const workTurn = turn.kind === "WORK";
      const dependencies = await orchestrationInputs(db, workTurn);
      const publicationIds = conflict ? conflictMembers(conflict).ids : [];
      const requiredDecisionScope = turn.review ? decisionScope(turn.review.original.payload) : undefined;
      async function verifyScope(tx: Prisma.TransactionClient, lock = false) {
        if (digest(await orchestrationInputs(tx, workTurn, lock)) !== digest(dependencies)) throw new Error("DEPENDENCY_CHANGED");
        if (requiredDecisionScope && await hasDecisionDependencyBlock(tx, { ...scope, boardId: job!.boardId }, requiredDecisionScope))
          throw new Error("UNRESOLVED_DECISION");
      }
      await verifyScope(db);
      if (conflict && conflict.status !== "OPEN") throw new Error("CONFLICT_CHANGED");
      const effective = conflict ? await db.collaborationDecision.findUnique({ where: { boardId_scopeKey: {
        boardId: job.boardId, scopeKey: conflict.scopeKey,
      } } }) : null;
      const required = [...new Set([turn.inputId, ...(turn.review ? [turn.review.originalId] : []),
        ...publicationIds, ...dependencies.inputs, ...(effective ? [effective.entryId] : [])])];
      const entries = await db.collaborationEntry.findMany({ where: { ...scope, id: { in: required } },
        include: { recipients: true, participant: true } });
      const entryRefs = z.array(z.object({ id: key, digest: key }));
      const ownProject = participant.projectId;
      const singleProject = await db.collaborationProject.count({ where: scope }) === 1;
      const contextEntries = entries.map((entry) => {
        const refs = entryRefs.safeParse(entry.evidence);
        if (!refs.success || refs.data.some((ref) => ![...evidences, ...ecosystem].some((allowed) => allowed.id === ref.id && allowed.digest === ref.digest)))
          throw new Error("INSUFFICIENT_EVIDENCE");
        const projectIds = [...new Set([...(entry.participant ? [entry.participant.projectId] : []),
          ...evidences.filter((item) => refs.data.some(({ id }) => id === item.id)).map(({ projectId }) => projectId)])];
        const explicitlyShared = projectIds.length > 0 && projectIds.every((id) => id === ownProject
          || evidences.some(({ id: evidenceId, projectId }) => projectId === id && refs.data.some((ref) => ref.id === evidenceId)));
        return { ...entry, recipients: entry.recipients.map(({ participantId }) => participantId),
          projectIds: projectIds.length || singleProject || (orchestration && entry.id === plan.targetId) ? projectIds : ["UNSCOPED"],
          explicitlyShared, content: JSON.stringify(entry.payload) };
      });
      const context = buildCollaborationContext({
        participantId: participant.id, projectId: participant.projectId,
        objective: plan.unit?.objective ?? job.board.task.objective, criteria: plan.unit?.criteria ?? job.board.task.criteria, constraints: job.board.task.constraints,
        responsibilities: turn.kind, focus: required, required,
        entries: contextEntries,
      });
      const contract = turn.kind === "WORK"
        ? "Emite un hallazgo o propuesta técnica sin ejecutar cambios. JSON: content (máximo 700 caracteres), evidenceId, certainty (OBSERVATION, INFERENCE, PROPOSAL o LIMITATION). Si hay un destino preautorizado en requests, puedes añadir request con unitId, kind y content; nunca inventes destinos."
        : conflict
        ? "Evalúa todas las alternativas y sus incompatibilidades. JSON: publicationIds (todos los IDs), evidenceId, candidateId (ID elegido o null), reason, alternatives (explicaciones), constraintsSatisfied (booleano). disposition opcional: SELECT, REJECT_ALL, COMBINE, PARTIAL o NEED_INFORMATION; combinedOption solo para COMBINE."
        : turn.kind === "CORRECT"
          ? "Corrige el resultado usando el feedback y las evidencias. JSON exacto con cinco campos, todos cadenas: originalId, feedbackId (la revisión recibida), evidenceId, content (máximo 650 caracteres), changes (una sola cadena de máximo 400 caracteres, sin listas ni objetos)."
          : "Evalúa exclusivamente la publicación indicada. JSON: reviewedId, evidenceId, verdict (APPROVED, CHANGES_REQUESTED, REJECTED, INSUFFICIENT_EVIDENCE o BLOCKED), reason, incorrect, preserve, criteria (listas de hasta tres textos breves). Si necesitas cambios, incorrect y criteria deben ser concretos y contener al menos un elemento.";
      const sent = { context, evidence, additionalEvidence: evidences.filter(({ id }) => id !== evidence.id), ecosystem,
        inputId: turn.inputId, round: turn.round,
        ...(dependencies.requests.length ? { requests: dependencies.requests } : {}),
        ...(turn.kind === "VERIFY" && dependencies.criteria.length ? { acceptanceCriteria: dependencies.criteria } : {}),
        participant: { projectId: participant.projectId, versionId: pin.versionId, skills: pin.skills,
          manifestDigest: pin.manifestDigest, effectivePermissions: pin.effectivePermissions },
        ...(conflict ? { publications: publicationIds, conflictRevision: conflict.revision, incompatibilities: conflictMembers(conflict).edges } : {}) };
      const evaluate = turn.kind === "VERIFY" && dependencies.criteria.length
        ? " Añade evaluations con criterionId, status, evidenceIds, reason y, si aplica, limitation y missing. Evalúa cada criterio por separado: SATISFIED, NOT_SATISFIED, INSUFFICIENT_EVIDENCE, BLOCKED o NOT_APPLICABLE." : "";
      const body = `${context.policy}\n${contract}${evaluate}\nResponde solo JSON. No inventes observaciones de ejecución.\nDatos: ${JSON.stringify(sent)}`;
      if (body.length > 12000 || hasSensitivePattern(body)) throw new Error("CONTEXT_LIMIT");
      const agent = z.object({ instructions: z.string(), description: z.string() }).parse(version.content);
      const directory = await writeSpecialistSandbox(compileTeam({ agents: [{ ...agent, kind: "PRIMARY", slug: pin.slug,
        model: pin.model, requested: [], skills }] }).files);
      const earlierModel = orchestration ? await db.collaborationTurn.findFirst({ where: { ...scope, executionId: job.id,
        participantId: participant.id, status: "COMPLETED" }, orderBy: { position: "desc" }, select: { model: true } }) : null;
      const recoveryPin = z.object({ providerID: key, id: key, source: z.literal("RECOVERY_SNAPSHOT"),
        previous: z.json().optional(), previousSessionId: z.string().nullable().optional(),
        previousErrorCode: z.string().nullable().optional() }).safeParse(turn.model).data;
      const previousModel = recoveryPin ?? z.object({ providerID: key, id: key }).safeParse(earlierModel?.model).data;
      const requestedModel = previousModel ? `${previousModel.providerID}/${previousModel.id}` : pin.model ?? undefined;
      let selection;
      for (let attempt = 0; ; attempt++) {
        try {
          selection = await engine.resolveModel(runtime, requestedModel);
          if (recoveryPin && (selection.model.id !== recoveryPin.id || selection.model.providerID !== recoveryPin.providerID))
            throw new Error("MODEL_IDENTITY_MISMATCH");
          break;
        } catch (error) {
          if (attempt >= 3 || (error as { status?: number }).status || (error as { code?: string }).code !== "MODEL_UNAVAILABLE") throw error;
          await new Promise((done) => setTimeout(done, 1500));
        }
      }
      // El servicio local descubre nuevos agentes mediante su índice de ubicaciones.
      await new Promise((done) => setTimeout(done, 1200));
      const session = await engine.createSession(directory, `${job.id}-feedback-${turn.position}-${turn.attempt + 1}`,
        `map-project-${pin.slug}`, selection.model);
      active = session.id;
      interrupted = false;
      await db.$transaction(async (tx) => {
        const { current, evidences: liveEvidence, ecosystem: liveEcosystem } = await authorize(tx, participant.id, true);
        if (digest([liveEvidence, liveEcosystem]) !== digest([evidences, ecosystem])) throw new Error("EVIDENCE_CHANGED");
        await verifyScope(tx, true);
        if (current.modelRequestCount >= plan.promptLimit) throw new Error("MODEL_REQUEST_LIMIT");
        await tx.collaborationExecution.update({ where: { id: job.id },
          data: { modelRequestCount: { increment: 1 }, activeSessionId: session.id } });
        if (!await tx.collaborationTurn.updateMany({ where: { id: turn.id, status: "PENDING" }, data: {
          status: "RUNNING", attempt: { increment: 1 }, sessionId: session.id, leaseToken: claim.leaseToken,
           context: sent, contextDigest: digest(sent), model: { ...selection.model, requested: selection.requested,
             source: previousModel ? "TURN_SNAPSHOT" : pin.model ? "AGENT_VERSION" : selection.source,
             resolvedAt: selection.resolvedAt, effective: null, ...(recoveryPin ? { recoveredFrom: recoveryPin } : {}) }, startedAt: new Date(),
        } }).then(({ count }) => count)) throw new Error("TURN_CHANGED");
        if (turn.reviewId && turn.kind === "VERIFY") await tx.collaborationReview.update({
          where: { id: turn.reviewId }, data: { status: "IN_REVIEW" },
        });
      });
      unsentReservation = session.id;
      await authorize(db, participant.id);
      await verifyScope(db);
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(new Error("MODEL_TIMEOUT")), 65000);
      let checking = false;
      const watcher = setInterval(() => {
        if (checking) return;
        checking = true;
        void authorize(db, participant.id).then(() => verifyScope(db)).catch((error) => abort.abort(error)).finally(() => { checking = false; });
      }, 500);
      let response;
      try {
        unsentReservation = null;
        invoking = true;
        response = await Promise.race([
          new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true })),
          engine.prompt(session.id, body, abort.signal),
        ]);
      } finally { clearInterval(watcher); clearTimeout(timer); }
      const raw = response.text.trim().replace(/^```(?:json)?\s*|\s*```$/gu, "");
      if (response.sessionId !== session.id || response.model?.id !== selection.model.id
        || response.model.providerID !== selection.model.providerID || hasSensitivePattern(raw)) throw new Error("MODEL_RESPONSE_INVALID");
      const parsed: unknown = JSON.parse(raw);
      const work = turn.kind === "WORK" ? workAnswer.parse(parsed) : null;
      const request = work?.request;
      if (work && dependencies.requests.length && !request) throw new Error("REQUIRED_REQUEST_MISSING");
      if (request && !dependencies.requests.some(({ unitId, kind }) => unitId === request.unitId && kind === request.kind))
        throw new Error("REQUEST_NOT_AUTHORIZED");
      const review = !conflict && turn.kind === "VERIFY"
        ? (dependencies.criteria.length ? orchestrationReview : reviewAnswer).parse(parsed) : null;
      const { evaluations, ...reviewFields } = review ? orchestrationReview.parse(review) : { evaluations: undefined };
      const assessed = review && dependencies.criteria.length ? validateAssessments(dependencies.criteria, evaluations ?? [],
        evidences.map(({ id }) => id), turn.input) : undefined;
      if (assessed && (!turn.review || participant.id !== plan.verifierId || participant.id === plan.responsibleId
        || turn.input.participantId !== plan.responsibleId || turn.input.executionId !== job.id)) throw new Error("CRITERION_VERIFIER_INVALID");
      const correction = turn.kind === "CORRECT" ? correctionAnswer.parse(parsed) : null;
      const resolution = conflict ? conflictAnswer.parse(parsed) : null;
      if ((work ?? review ?? correction ?? resolution)?.evidenceId !== evidence.id
        || (review && review.reviewedId !== turn.inputId)
        || (correction && (correction.originalId !== turn.review?.originalId || correction.feedbackId !== turn.inputId))
         || (resolution && conflict && (resolution.publicationIds.length !== publicationIds.length
           || !publicationIds.every((id) => resolution.publicationIds.includes(id))
          || (resolution.candidateId && (!resolution.constraintsSatisfied || !resolution.publicationIds.includes(resolution.candidateId))))))
        throw new Error("MODEL_REFERENCE_MISMATCH");
      const retries = await engine.observedRetries?.(session.id) ?? null;
      await db.$transaction(async (tx) => {
        const { evidences: liveEvidence, ecosystem: liveEcosystem } = await authorize(tx, participant.id, true);
        if (digest([liveEvidence, liveEcosystem]) !== digest([evidences, ecosystem])) throw new Error("EVIDENCE_CHANGED");
        await verifyScope(tx, true);
        if (conflict) {
          const status = await tx.collaborationConflict.findUnique({ where: { id: conflict.id } });
          const slot = await tx.collaborationDecision.findUnique({ where: { boardId_scopeKey: { boardId: job.boardId, scopeKey: conflict.scopeKey } } });
          if (status?.status !== "OPEN" || status.revision !== conflict.revision || slot?.entryId !== effective?.entryId) throw new Error("CONFLICT_CHANGED");
        }
        const payload = {
          title: work ? "Resultado de unidad" : conflict ? "Evaluación de conflicto" : correction ? "Resultado corregido" : "Revisión independiente",
          content: (review ?? resolution)?.reason ?? (work ?? correction)!.content,
          ...(work ? { evidenceId: work.evidenceId, certainty: work.certainty } : {}), ...reviewFields, ...correction, ...resolution,
          round: turn.round, originalId: turn.review?.originalId ?? null,
          ...(resolution ? { effectiveId: effective?.entryId ?? null, revision: conflict!.revision } : {}),
          ...(review ? { responsibleId: plan.responsibleId ?? null } : {}),
        };
        const board = await tx.collaborationBoard.update({ where: { id: job.boardId }, data: { revision: { increment: 1 } } });
        if (board.revision > 500) throw new Error("BOARD_LIMIT");
        const entry = await tx.collaborationEntry.create({ data: { ...scope, boardId: job.boardId, executionId: job.id,
          participantId: participant.id, sessionId: session.id, sequence: board.revision, authorId: participant.id, authorType: "AGENT",
          visibility: "SHARED", kind: work ? "FINDING" : conflict ? "PROPOSAL" : correction ? turn.review!.original.kind : "REVIEW_RESULT",
          correlationId: turn.reviewId ?? conflict?.id ?? job.id, requestKey: turn.id, requestDigest: digest(payload), replyToId: turn.inputId,
          payload, evidence: [...evidences.map(({ id, digest, projectId }) => ({ type: "PROJECT_EVIDENCE", id, digest, projectId })),
            ...ecosystem.map(({ id, digest, version }) => ({ type: "ECOSYSTEM_REPORT", id, digest, graphVersion: version }))],
        } });
        if (request) {
          const target = await tx.collaborationExecution.findFirstOrThrow({ where: { ...scope, orchestrationPlanId: job.orchestrationPlanId,
            orchestrationUnitId: request.unitId }, include: { turns: { where: { position: 0 }, select: { participantId: true } } } });
          const recipient = target.turns[0]?.participantId;
          if (!recipient) throw new Error("REQUEST_NOT_AUTHORIZED");
          const destination = await tx.collaborationParticipant.findFirstOrThrow({ where: { ...scope, id: recipient } });
          await tx.$queryRaw`SELECT id FROM "project" WHERE id = ${destination.projectId} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM "specialistAssignment" WHERE id = ${destination.assignmentId} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM "collaborationParticipant" WHERE id = ${recipient} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM "collaborationExecution" WHERE id = ${target.id} FOR SHARE`;
          if (!await tx.collaborationExecution.count({ where: { ...scope, id: target.id, status: "PENDING",
            consentRevokedAt: null, cancelRequestedAt: null } }) || !await tx.collaborationParticipant.count({
            where: { ...scope, id: recipient, withdrawnAt: null, assignment: { enabled: true, project: { status: "ACTIVE" } } } }))
            throw new Error("REQUEST_NOT_AUTHORIZED");
          if (request.kind === "DELEGATION_REQUEST") {
            const live = await tx.$queryRaw<{ enabled: boolean }[]>`SELECT enabled FROM "specialistDelegation"
              WHERE "workspaceId" = ${scope.workspaceId} AND "projectId" = ${destination.projectId}
              AND "fromId" = ${participant.assignmentId} AND "toId" = ${destination.assignmentId} FOR SHARE`;
            if (destination.projectId !== participant.projectId || !live[0]?.enabled) throw new Error("DELEGATION_REVOKED");
          }
          const next = await tx.collaborationBoard.update({ where: { id: job.boardId }, data: { revision: { increment: 1 } } });
          if (next.revision > 500) throw new Error("BOARD_LIMIT");
          const posted = await tx.collaborationEntry.create({ data: { ...scope, boardId: job.boardId, executionId: job.id, sessionId: session.id,
            participantId: participant.id, authorId: participant.id, authorType: "AGENT", kind: request.kind, visibility: "DIRECTED",
            sequence: next.revision, correlationId: job.id, requestKey: `${turn.id}:request`, requestDigest: digest(request),
            replyToId: entry.id, payload: { title: request.kind, content: request.content, requestedUnitId: request.unitId },
            evidence: json.parse(entry.evidence) } });
          await tx.collaborationRecipient.create({ data: { ...scope, entryId: posted.id, participantId: recipient } });
        }
        if (work && dependencies.answer) {
          const question = await tx.collaborationEntry.findFirstOrThrow({ where: { ...scope, id: dependencies.answer, kind: "QUESTION" } });
          if (!question.participantId) throw new Error("REQUEST_NOT_AUTHORIZED");
          const next = await tx.collaborationBoard.update({ where: { id: job.boardId }, data: { revision: { increment: 1 } } });
          if (next.revision > 500) throw new Error("BOARD_LIMIT");
          const response = { title: "Respuesta dirigida", content: work.content, resultId: entry.id };
          const posted = await tx.collaborationEntry.create({ data: { ...scope, boardId: job.boardId, executionId: job.id, sessionId: session.id,
            participantId: participant.id, authorId: participant.id, authorType: "AGENT", kind: "ANSWER", visibility: "DIRECTED",
            sequence: next.revision, correlationId: question.correlationId, requestKey: `${turn.id}:answer`, requestDigest: digest(response),
            replyToId: question.id, payload: response, evidence: json.parse(entry.evidence) } });
          await tx.collaborationRecipient.create({ data: { ...scope, entryId: posted.id, participantId: question.participantId } });
        }
        if (!await tx.collaborationTurn.updateMany({ where: { id: turn.id, status: "RUNNING", leaseToken: claim.leaseToken },
          data: { status: "COMPLETED", resultId: entry.id, completedAt: new Date(), leaseToken: null, errorCode: null,
            model: { ...selection.model, requested: selection.requested,
              source: previousModel ? "TURN_SNAPSHOT" : pin.model ? "AGENT_VERSION" : selection.source,
              resolvedAt: selection.resolvedAt, effective: { ...response.model }, ...(recoveryPin ? { recoveredFrom: recoveryPin } : {}) },
            ...(assessed ? { criterionAssessment: { planDigest: dependencies.planDigest!, publicationId: turn.inputId,
              evaluations: assessed, decisions: dependencies.decisions } } : {}) } }).then(({ count }) => count))
          throw new Error("TURN_CHANGED");
        if (conflict && resolution) {
          const actionable = resolution.constraintsSatisfied && (resolution.candidateId ||
            ["REJECT_ALL", "COMBINE", "PARTIAL"].includes(resolution.disposition ?? ""));
          await tx.collaborationConflict.update({ where: { id: conflict.id }, data: actionable
            ? { proposalId: entry.id, status: "RESOLUTION_PROPOSED" } : { status: "BLOCKED" } });
        }
        if (work && plan.verifierId !== participant.id) {
          const created = await tx.collaborationReview.create({ data: { ...scope, boardId: job.boardId, originalId: entry.id } });
          await tx.collaborationTurn.create({ data: { ...scope, executionId: job.id, reviewId: created.id,
            participantId: plan.verifierId, position: turn.position + 1, round: 0, kind: "VERIFY", inputId: entry.id, dependencyId: turn.id } });
        }
        const needsCorrection = review && ["REJECTED", "CHANGES_REQUESTED"].includes(review.verdict);
        if (turn.reviewId) {
          const next = correction ? "VERIFY" : needsCorrection && turn.round < 2 ? "CORRECT" : null;
          if (next) await tx.collaborationTurn.create({ data: { ...scope, executionId: job.id, reviewId: turn.reviewId,
            participantId: next === "VERIFY" ? plan.verifierId : plan.responsibleId!,
            kind: next, position: turn.position + 1, round: turn.round + Number(next === "CORRECT"),
            dependencyId: turn.id, inputId: entry.id } });
          await tx.collaborationReview.update({ where: { id: turn.reviewId }, data: { round: turn.round,
            status: next ? (correction ? "IN_REVIEW" : "CHANGES_REQUESTED") : needsCorrection ? "REJECTED" : review!.verdict } });
        }
        await tx.collaborationExecution.update({ where: { id: job.id }, data: { activeSessionId: null,
          checkpoint: [...json.parse(current.checkpoint), { turnId: turn.id, entryId: entry.id, retries }] } });
      });
      active = null;
    }
  } catch (error) {
    if (!await db.collaborationExecution.count({ where: owned() })) return;
    const status = (error as { status?: number })?.status;
    const reason = invoking && error instanceof Error && error.message === "ENGINE_PAUSED" ? "MODEL_OUTCOME_UNCERTAIN"
      : status === 401 || status === 429 ? `PROVIDER_${status}`
      : error instanceof z.ZodError || error instanceof SyntaxError ? "MODEL_STRUCTURE_INVALID"
      : error instanceof Error && /^[A-Z_0-9]+$/u.test(error.message) ? error.message : "FEEDBACK_FAILED";
    await recordProviderPause(db, machineId, claim.id, orchestration ? "ORCHESTRATION" : "FEEDBACK", error,
      async (tx) => Boolean(await tx.collaborationExecution.count({ where: owned() })));
    if (!await db.collaborationExecution.count({ where: owned() })) return;
    if (active && reason !== "INTERRUPTION_UNCONFIRMED" && engine) {
      await stopOwnedSession(engine, active).then(() => { interrupted = true; }, () => { interrupted = false; });
    }
    await db.$transaction(async (tx) => {
      if (orchestration) await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${scope.taskId} FOR UPDATE`;
      const execution = await tx.collaborationExecution.findFirst({ where: owned() });
      if (!execution) return;
      const unconfirmed = Boolean(active && !interrupted);
      const cancelled = !unconfirmed && Boolean(execution.cancelRequestedAt);
      if (!unconfirmed && !cancelled && !invoking && reason === "ENGINE_PAUSED") {
        if (!await tx.collaborationExecution.updateMany({ where: owned(), data: { status: "PENDING",
          activeSessionId: null, leaseToken: null, leaseExpiresAt: null, errorCode: reason, attempt: { decrement: 1 },
          ...(unsentReservation !== null && execution.activeSessionId === unsentReservation ? { modelRequestCount: { decrement: 1 } } : {}),
        } }).then(({ count }) => count)) return;
        if (unsentReservation && turnId) await tx.collaborationTurn.updateMany({ where: { id: turnId, leaseToken: claim.leaseToken },
          data: { status: "PENDING", leaseToken: null, sessionId: null, startedAt: null, attempt: { decrement: 1 } } });
        if (job.orchestrationPlanId) await consolidateOrchestration(tx, job.orchestrationPlanId);
        return;
      }
      const terminal = cancelled ? "CANCELLED" : "BLOCKED";
      if (!await tx.collaborationExecution.updateMany({ where: owned(), data: { status: terminal,
        activeSessionId: unconfirmed ? active : null, leaseToken: null, leaseExpiresAt: null, completedAt: new Date(),
        ...(unsentReservation !== null && execution.activeSessionId === unsentReservation ? { modelRequestCount: { decrement: 1 } } : {}),
        errorCode: unconfirmed ? "INTERRUPTION_UNCONFIRMED" : reason } }).then(({ count }) => count)) return;
      const turn = await tx.collaborationTurn.findFirst({ where: { executionId: job.id,
        ...(turnId ? { id: turnId } : { sessionId: active }), status: { in: ["PENDING", "RUNNING", "BLOCKED"] } } });
      if (turn) await tx.collaborationTurn.update({ where: { id: turn.id }, data: {
        status: terminal, sessionId: active ?? turn.sessionId, errorCode: reason,
        interruption: active ? unconfirmed ? "UNCONFIRMED" : "CONFIRMED" : turn.interruption,
        leaseToken: null, completedAt: new Date(),
      } });
      if (turn?.reviewId) await tx.collaborationReview.update({ where: { id: turn.reviewId }, data: { status: terminal } });
      if (job.orchestrationPlanId) await consolidateOrchestration(tx, job.orchestrationPlanId);
    });
  }
}
