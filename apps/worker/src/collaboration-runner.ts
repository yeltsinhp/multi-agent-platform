import { fileURLToPath } from "node:url";
import { z } from "zod";
import { getPrisma } from "@multi-agent-platform/database";
import { digest, compileTeam } from "@multi-agent-platform/core/specialist-compiler";
import { writeSpecialistSandbox } from "@multi-agent-platform/core/specialist-sandbox";
import { assertAnalyzerFixturePath, hasSensitivePattern } from "@multi-agent-platform/project-analyzer";
import type { ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { stopOwnedSession } from "./analysis-runner.js";
import type { ClaimedAnalysis } from "./queue.js";
import { runFeedback } from "./collaboration-feedback-runner.js";
import { feedbackPlan } from "../../web/lib/server/collaboration-feedback.ts";
import { readHistoricalTurns } from "../../web/lib/server/collaboration-turns.ts";
import { recordProviderPause } from "../../../packages/database/src/provider-management.ts";
import { buildCollaborationContext, validateTurnDependencies } from "../../web/lib/server/collaboration-protocol.ts";

const planSchema = z.object({
  participants: z.array(z.string()).length(3),
  mode: z.enum(["SEQUENTIAL", "NETWORK"]),
  evidenceId: z.string(), marker: z.string().regex(/^BB-[a-f0-9]{12}$/u),
  objective: z.string().max(300), criteria: z.array(z.string().max(300)).max(8),
});
const pinSchema = z.object({ versionId: z.string(), slug: z.string(), model: z.string().nullable(),
  skills: z.array(z.object({ definitionId: z.string(), versionId: z.string() })) });
const answerSchema = z.object({
  content: z.string().min(1).max(1000), marker: z.string(),
  replyTo: z.string().nullable(), evidenceId: z.string(),
  verdict: z.enum(["APPROVED", "CHANGES_REQUESTED", "REJECTED", "INSUFFICIENT_EVIDENCE", "BLOCKED"]).nullable(),
}).strict();
const historySchema = z.array(z.object({ turn: z.number().int(), entryId: z.string(), participantId: z.string().optional() }).passthrough()).max(3);

export async function runCollaboration(input: { claim: ClaimedAnalysis; machineId: string; engine?: ExecutionEngine;
  database?: ReturnType<typeof getPrisma> }) {
  const db = input.database ?? getPrisma();
  const { claim, engine, machineId } = input;
  const owned = () => ({ id: claim.id, status: "RUNNING" as const, leaseToken: claim.leaseToken, leaseExpiresAt: { gt: new Date() } });
  const job = await db.collaborationExecution.findFirst({ where: owned(), include: { board: { include: { task: true } } } });
  if (!job) return;
  if (feedbackPlan.safeParse(job.snapshot).success) return runFeedback({ ...input, database: db });
  let active = job.activeSessionId;
  let attemptedModel: string | null = null;
  const tenant = { workspaceId: job.workspaceId, taskId: job.taskId };
  try {
    if (active) {
      if (!engine || job.machineId !== machineId) throw new Error("INTERRUPTION_UNCONFIRMED");
      await stopOwnedSession(engine, active).catch(() => { throw new Error("INTERRUPTION_UNCONFIRMED"); });
      if (!(await db.collaborationExecution.updateMany({ where: owned(), data: { activeSessionId: null } })).count) return;
      active = null;
      throw new Error("MODEL_OUTCOME_UNCERTAIN");
    }
    if (!engine?.resolveModel || job.machineId !== machineId) throw new Error("ENGINE_NOT_AVAILABLE");
    const plan = planSchema.parse(job.snapshot);
    if (digest(job.snapshot) !== job.snapshotDigest || job.board.task.pattern !== plan.mode
      || job.board.task.objective !== plan.objective || digest(job.board.task.criteria) !== digest(plan.criteria))
      throw new Error("INPUT_CHANGED");
    const participants = await db.collaborationParticipant.findMany({ where: { ...tenant, id: { in: plan.participants } } });
    const parsedHistory = historySchema.safeParse(job.checkpoint);
    if (!parsedHistory.success) throw new Error("HISTORICAL_CHECKPOINT_INVALID");
    const history = parsedHistory.data;
    const recoveryModel = await db.providerEvent.findFirst({ where: { machineId, executionId: job.id,
      kind: "LEGACY_RECOVERY_MODEL" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const kinds = plan.mode === "SEQUENTIAL" ? ["FINDING", "PROPOSAL", "REVIEW_RESULT"] : ["QUESTION", "ANSWER", "REVIEW_RESULT"];
    const legacyEntries = await db.collaborationEntry.findMany({ where: { ...tenant, executionId: job.id }, orderBy: { sequence: "asc" } });
    if (legacyEntries.length !== history.length || !readHistoricalTurns(job, legacyEntries, participants).recoverable)
      throw new Error("HISTORICAL_CHECKPOINT_INCOMPLETE");
    if (history.some(({ entryId, participantId }, index) => {
      const entry = legacyEntries[index]!;
      return entry.id !== entryId || participantId !== plan.participants[index] || entry.kind !== kinds[index]
        || entry.authorType !== "AGENT" || entry.authorId !== participantId || entry.visibility !== "SHARED"
        || entry.replyToId !== (legacyEntries[index - 1]?.id ?? null);
    })) throw new Error("HISTORICAL_CHECKPOINT_INVALID");
    if (participants.length !== 3 || new Set(participants.map(({ assignmentId }) => assignmentId)).size !== 3
      || participants.find(({ id }) => id === plan.participants[2])?.role !== "VERIFIER")
      throw new Error("PARTICIPANTS_INVALID");
    validateTurnDependencies(plan.mode, plan.participants.slice(1).map((toId, index) => ({ fromId: plan.participants[index]!, toId })));
    const evidence = await db.projectAnalysisEvidence.findFirst({
      where: { id: plan.evidenceId, analysis: { workspaceId: job.workspaceId, status: "COMPLETED", location: { machineId, status: "VERIFIED" },
        projectId: { in: participants.map(({ projectId }) => projectId) } } },
      select: { id: true, digest: true, relativePath: true, analysis: { select: { id: true, projectId: true, accessGrantId: true,
        location: { select: { canonicalPath: true } } } } },
    });
    if (!evidence?.analysis.location.canonicalPath || evidence.relativePath !== "integration-contracts.json"
      || !participants.every(({ projectId }) => projectId === evidence.analysis.projectId)) throw new Error("EVIDENCE_INVALID");
    assertAnalyzerFixturePath(evidence.analysis.location.canonicalPath);
    if (!/[/\\]eco-a-core$/iu.test(evidence.analysis.location.canonicalPath)) throw new Error("FIXTURE_NOT_ALLOWED");
    if (legacyEntries.some(({ evidence: refs }) => !z.array(z.object({ id: z.literal(evidence.id),
      digest: z.literal(evidence.digest) })).min(1).safeParse(refs).success)) throw new Error("HISTORICAL_EVIDENCE_CHANGED");

    async function validate(participant: (typeof participants)[number], store: import("@multi-agent-platform/database").Prisma.TransactionClient = db) {
      const now = new Date();
      const current = await store.collaborationExecution.findFirst({ where: { ...owned(), cancelRequestedAt: null, consentRevokedAt: null,
        board: { closedAt: null, task: { status: "READY", workspace: { status: "ACTIVE" } } } } });
      if (!current) throw new Error("LEASE_OR_CANCEL");
      if (!await store.collaborationParticipant.count({ where: { ...tenant, id: participant.id, withdrawnAt: null } }))
        throw new Error("PARTICIPANT_REVOKED");
      const machine = await store.localMachine.findFirst({ where: { id: machineId, status: "ACTIVE", providerPauseCode: null } });
      if (!machine) throw new Error("ENGINE_PAUSED");
      if (!await store.workspaceMembership.count({ where: { workspaceId: job!.workspaceId, userId: job!.requestedById, role: "OWNER", status: "ACTIVE" } })
        || !await store.projectAccessGrant.count({ where: { id: evidence!.analysis.accessGrantId, workspaceId: job!.workspaceId,
          projectId: participant.projectId, status: "ACTIVE", allowAiProcessing: true,
          scopes: { has: "TRANSMIT_SANITIZED_EVIDENCE" }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } }))
        throw new Error("PERMISSION_REVOKED");
      const latest = await store.projectAnalysis.findFirst({
        where: { workspaceId: job!.workspaceId, projectId: participant.projectId, status: { in: ["COMPLETED", "PARTIAL"] },
          project: { status: "ACTIVE", analysisStatus: { not: "OUTDATED" } } },
        orderBy: { version: "desc" }, select: { id: true },
      });
      if (latest?.id !== evidence!.analysis.id) throw new Error("EVIDENCE_STALE");
      const pin = pinSchema.parse(participant.snapshot);
      const assignment = await store.specialistAssignment.findFirst({ where: { id: participant.assignmentId, workspaceId: job!.workspaceId,
        projectId: participant.projectId, enabled: true, versionId: pin.versionId,
        version: { published: true, definition: { status: "ACTIVE" } }, project: { status: "ACTIVE" } },
        include: { version: true, skills: { where: { enabled: true }, include: { version: { include: { definition: true } } } } } });
      if (!assignment || assignment.skills.length !== pin.skills.length || !pin.skills.every((skill) => assignment.skills.some(
        ({ definitionId, versionId, version }) => definitionId === skill.definitionId && versionId === skill.versionId
          && version.published && version.definition.status === "ACTIVE"))) throw new Error("PIN_REVOKED");
      return { current, pin, assignment };
    }

    for (const accepted of history) await validate(participants.find(({ id }) => id === accepted.participantId)!);
    for (let turn = history.length; turn < 3; turn++) {
      const participant = participants.find(({ id }) => id === plan.participants[turn])!;
      const { current, pin, assignment } = await validate(participant);
      if (current.modelRequestCount >= 4) throw new Error("MODEL_REQUEST_LIMIT");
      const prior = await db.collaborationEntry.findMany({ where: { ...tenant, executionId: job.id }, orderBy: { sequence: "asc" } });
      const focus = prior.at(-1);
      if (turn !== prior.length || (turn > 0 && !focus)) throw new Error("CHECKPOINT_INVALID");
      const context = buildCollaborationContext({
        participantId: participant.id, projectId: participant.projectId, objective: plan.objective, criteria: plan.criteria,
        constraints: ["Solo contrato estático sintético. Sin herramientas."], responsibilities: kinds[turn]!,
        focus: prior.map(({ id }) => id), entries: prior.map((entry) => ({
          ...entry, projectIds: [participant.projectId], recipients: [], content: JSON.stringify(entry.payload),
        })),
      });
      const evidencePayload = { id: evidence.id, observation: "GET /books declara respuesta BookList, versión v1; no verifica runtime." };
      const taskText = turn === 0
        ? `Devuelve ${kinds[turn]} sobre si cambiar el tipo de un campo de BookList puede afectar a consumidores. Copia el marcador ${plan.marker}. replyTo=null.`
        : `Devuelve ${kinds[turn]} sobre el contrato. Extrae el marcador de los mensajes persistidos y copia el ID del último en replyTo.`;
      const verdictRule = turn === 2
        ? "Eres el verificador independiente. El campo verdict es obligatorio y no puede ser null: elige APPROVED, CHANGES_REQUESTED, REJECTED, INSUFFICIENT_EVIDENCE o BLOCKED tras contrastar los mensajes y el contrato."
        : "El campo verdict debe ser null.";
      const body = `${taskText} Solo JSON con content (máximo 600 caracteres), marker, replyTo, evidenceId y verdict. Copia exactamente el ID de evidence.id en evidenceId. ${verdictRule} Datos: ${JSON.stringify({ context, evidence: evidencePayload })}`;
      if (hasSensitivePattern(body)) throw new Error("CONTEXT_REJECTED");
      const agentContent = z.object({ instructions: z.string(), description: z.string() }).parse(assignment.version.content);
      const files = compileTeam({ agents: [{ slug: pin.slug, kind: "PRIMARY", ...agentContent, model: pin.model,
        requested: [], skills: [] }] }).files;
      const directory = await writeSpecialistSandbox(files);
      const agent = `map-project-${pin.slug}`;
      let selection;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const recovered = turn === history.length && recoveryModel?.createdAt && (!job.completedAt || recoveryModel.createdAt > job.completedAt)
            ? recoveryModel.code : null;
          selection = await engine.resolveModel(fileURLToPath(new URL("../../../sandbox/analyzer-runtime", import.meta.url)), recovered ?? pin.model ?? undefined);
          if (recovered && recovered !== `${selection.model.providerID}/${selection.model.id}`) throw new Error("MODEL_IDENTITY_MISMATCH");
          break;
        } catch (error) {
          if (attempt === 3 || (error as { status?: number }).status || (error as { code?: string }).code !== "MODEL_UNAVAILABLE") throw error;
          await new Promise((done) => setTimeout(done, 1500));
        }
      }
      if (!selection) throw new Error("MODEL_UNAVAILABLE");
      attemptedModel = `${selection.model.providerID}/${selection.model.id}`;
      // El servicio puede tardar en descubrir una ubicación recién escrita.
      await new Promise((done) => setTimeout(done, 2000));
      await validate(participant);
      const session = await engine.createSession(directory, `${job.id}-${turn + 1}`, agent, selection.model);
      const reserved = await db.collaborationExecution.updateMany({ where: { ...owned(), cancelRequestedAt: null, consentRevokedAt: null },
        data: { activeSessionId: session.id, modelRequestCount: { increment: 1 } } });
      if (!reserved.count) return;
      active = session.id;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(new Error("MODEL_TIMEOUT")), 65000);
      let checking = false;
      const watcher = setInterval(() => {
        if (checking) return;
        checking = true;
        void validate(participant).catch((error) => abort.abort(error)).finally(() => { checking = false; });
      }, 1500);
      let response;
      try { response = await engine.prompt(session.id, body, abort.signal); }
      finally { clearInterval(watcher); clearTimeout(timer); }
      if (abort.signal.aborted) throw abort.signal.reason;
      const parsed = answerSchema.parse(JSON.parse(response.text.trim().replace(/^```(?:json)?\s*|\s*```$/gu, "")));
      if (response.sessionId !== session.id || response.model?.id !== selection.model.id
        || response.model.providerID !== selection.model.providerID) throw new Error("MODEL_IDENTITY_MISMATCH");
      if (parsed.marker !== plan.marker) throw new Error("MODEL_MARKER_MISMATCH");
      if (parsed.replyTo !== (focus?.id ?? null) || parsed.evidenceId !== evidence.id) throw new Error("MODEL_REFERENCE_MISMATCH");
      if (Boolean(parsed.verdict) !== (turn === 2) || hasSensitivePattern(parsed.content)) throw new Error("MODEL_CONTRACT_INVALID");
      const retries = await engine.observedRetries?.(session.id) ?? null;
      await validate(participant);
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "collaborationTask" WHERE id = ${job.taskId} FOR UPDATE`;
        await validate(participant, tx);
        const claimed = await tx.collaborationExecution.updateMany({ where: { ...owned(), cancelRequestedAt: null, consentRevokedAt: null,
          board: { closedAt: null, task: { status: "READY" } } }, data: { activeSessionId: null } });
        if (!claimed.count) throw new Error("LEASE_OR_CANCEL");
        const board = await tx.collaborationBoard.update({ where: { id: job.boardId }, data: { revision: { increment: 1 } } });
        if (board.revision > 500) throw new Error("BOARD_LIMIT");
        const entry = await tx.collaborationEntry.create({ data: {
          ...tenant, boardId: board.id, executionId: job.id, participantId: participant.id, sessionId: session.id,
          authorType: "AGENT", authorId: participant.id, kind: kinds[turn]!, visibility: "SHARED",
          sequence: board.revision, correlationId: job.id, requestKey: `${job.id}-${turn}`, requestDigest: digest(parsed),
          replyToId: focus?.id ?? null, payload: { title: kinds[turn]!, ...parsed }, evidence: [{ id: evidence.id, digest: evidence.digest }],
        } });
        history.push({ turn, entryId: entry.id, sessionId: session.id, participantId: participant.id, versionId: pin.versionId,
          context: context.messages, contextDigest: digest({ context, evidence: evidencePayload }), selection, effective: response.model!, retries });
        await tx.collaborationExecution.update({ where: { id: job.id }, data: { checkpoint: z.array(z.json()).parse(history) } });
      }, { isolationLevel: "Serializable" });
      active = null;
    }
    const completed = await db.collaborationExecution.updateMany({ where: { ...owned(), cancelRequestedAt: null, consentRevokedAt: null },
      data: { status: "COMPLETED", completedAt: new Date(), leaseToken: null, leaseExpiresAt: null } });
    if (!completed.count) throw new Error("LEASE_OR_CANCEL");
  } catch (error) {
    const code = (error as { status?: number })?.status;
    await recordProviderPause(db, machineId, claim.id, "COLLABORATION", error,
      async (tx) => Boolean(await tx.collaborationExecution.count({ where: owned() })));
    const current = await db.collaborationExecution.findFirst({ where: owned() });
    if (!current) return;
    let unconfirmed = error instanceof Error && error.message === "INTERRUPTION_UNCONFIRMED";
    if (active && !unconfirmed) {
      if (!engine || machineId !== job.machineId) unconfirmed = true;
      else await stopOwnedSession(engine, active).catch(() => { unconfirmed = true; });
    }
    const reason = error instanceof Error && /^[A-Z_]+$/u.test(error.message) ? error.message : "COLLABORATION_ERROR";
    await db.$transaction(async (tx) => {
      const updated = await tx.collaborationExecution.updateMany({ where: owned(), data: {
        status: unconfirmed || code === 401 || code === 429 || !current.cancelRequestedAt ? "BLOCKED" : "CANCELLED",
        activeSessionId: unconfirmed ? active : null, completedAt: new Date(), leaseToken: null, leaseExpiresAt: null,
        errorCode: unconfirmed ? "INTERRUPTION_UNCONFIRMED" : code ? `PROVIDER_${code}` : reason,
      } });
      if (updated.count && attemptedModel && /^openai\/[\w./:-]{1,150}$/u.test(attemptedModel) && (code === 401 || code === 429))
        await tx.providerEvent.create({ data: { machineId, executionId: job.id, kind: "LEGACY_MODEL_REJECTED",
          source: "COLLABORATION", code: attemptedModel } });
    });
  }
}
