import type { Prisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { key } from "./collaboration-protocol.ts";
import { ServiceError } from "./errors.ts";

export type BoardScope = { workspaceId: string; taskId: string; boardId: string };
export const decisionChoice = z.object({ scopeKey: key, option: key }).strict();
const decisionPayload = z.object({ decision: decisionChoice });
export const unresolvedConflictStates = ["OPEN", "RESOLUTION_PROPOSED", "BLOCKED"];
export function decisionScope(payload: unknown) {
  return decisionPayload.safeParse(payload).data?.decision.scopeKey;
}
const invalid = (message: string) => new ServiceError("CONFLICT", message, 409);
const revisionHistory = z.array(z.object({ revision: z.number().int(), edges: z.array(z.tuple([key, key])),
  previousProposalId: key.nullable(), reason: z.string() }));
export function conflictMembers(conflict: { leftId: string; rightId: string; revisions: unknown }) {
  const history = revisionHistory.parse(conflict.revisions);
  const edges = history.at(-1)?.edges ?? [[conflict.leftId, conflict.rightId]];
  return { edges, ids: [...new Set(edges.flat())].sort() };
}
export function hasDecisionDependencyBlock(tx: Prisma.TransactionClient, scope: BoardScope, scopeKey: string) {
  return tx.collaborationConflict.count({ where: { ...scope, scopeKey, status: { in: unresolvedConflictStates } } });
}

export const conflictCommands = [
  z.object({ action: z.literal("registerConflict"), taskId: key, scopeKey: key,
    leftId: key, rightId: key, description: z.string().trim().min(10).max(600) }).strict(),
  z.object({ action: z.literal("resolveConflict"), taskId: key, conflictId: key,
    proposalId: key, approve: z.boolean() }).strict(),
] as const;

export async function registerConflict(tx: Prisma.TransactionClient, scope: BoardScope,
  input: { scopeKey: string; leftId: string; rightId: string; description: string }) {
  const [leftId, rightId] = [input.leftId, input.rightId].sort() as [string, string];
  const candidates = await tx.collaborationEntry.findMany({ where: { ...scope, id: { in: [leftId, rightId] },
    visibility: "SHARED", kind: { in: ["PROPOSAL", "DECISION"] } } });
  if (candidates.length !== 2 || candidates.some(({ payload }) =>
    decisionPayload.safeParse(payload).data?.decision.scopeKey !== input.scopeKey))
    throw invalid("Las publicaciones deben ser distintas y pertenecer al alcance del conflicto");
  const existing = await tx.collaborationConflict.findMany({ where: { ...scope, scopeKey: input.scopeKey }, orderBy: { createdAt: "asc" } });
  const exact = existing.find((item) => unresolvedConflictStates.includes(item.status)
    && conflictMembers(item).edges.some(([left, right]) => left === leftId && right === rightId));
  if (exact) return exact;
  const current = existing.find((item) => unresolvedConflictStates.includes(item.status));
  if (current) {
    const { edges, ids } = conflictMembers(current);
    if (new Set([...ids, leftId, rightId]).size > 12) throw invalid("El conjunto supera el límite de alternativas");
    const revision = current.revision + 1;
    return tx.collaborationConflict.update({ where: { id: current.id }, data: {
      revision, status: "OPEN", proposalId: null,
      revisions: [...revisionHistory.parse(current.revisions), { revision, edges: [...edges, [leftId, rightId]],
        previousProposalId: current.proposalId, reason: input.description }],
    } });
  }
  const closed = existing.find((item) => item.leftId === leftId && item.rightId === rightId);
  if (closed) return closed;
  return tx.collaborationConflict.create({ data: { ...scope, scopeKey: input.scopeKey, description: input.description, leftId, rightId } });
}

export async function recordDecision(tx: Prisma.TransactionClient, scope: BoardScope, entryId: string,
  decision: { scopeKey: string; option: string }) {
  const slot = { boardId: scope.boardId, scopeKey: decision.scopeKey };
  const effective = await tx.collaborationDecision.findUnique({ where: { boardId_scopeKey: slot }, include: { entry: true } });
  if (effective && decisionPayload.parse(effective.entry.payload).decision.option === decision.option) return;
  const open = await tx.collaborationConflict.findFirst({ where: { ...scope, scopeKey: decision.scopeKey,
    status: { in: unresolvedConflictStates } }, include: { left: true, right: true } });
  if (open || effective) {
    const anchor = effective?.entryId ?? [open!.left, open!.right].find(({ payload }) =>
      decisionPayload.parse(payload).decision.option !== decision.option)?.id;
    if (!anchor) return; // Alternativa equivalente: no se inventa una incompatibilidad.
    await registerConflict(tx, scope, { scopeKey: decision.scopeKey, leftId: anchor, rightId: entryId,
      description: "Dos decisiones eligen opciones distintas para la misma clave exclusiva." });
    return;
  }
  await tx.collaborationDecision.create({ data: { ...scope, ...slot, entryId } });
}

// Solo para resultados de participantes de un turno autenticado. Una propuesta
// compite por una clave explícita, pero nunca escribe el puntero efectivo.
export async function recordExclusiveProposal(tx: Prisma.TransactionClient, scope: BoardScope, entryId: string,
  choice: z.infer<typeof decisionChoice>) {
  const active = await tx.collaborationDecision.findUnique({ where: { boardId_scopeKey: { boardId: scope.boardId, scopeKey: choice.scopeKey } },
    include: { entry: true } });
  const alternatives = await tx.collaborationEntry.findMany({ where: { ...scope, kind: "PROPOSAL", visibility: "SHARED",
    authorType: "AGENT", id: { not: entryId }, payload: { path: ["decision", "scopeKey"], equals: choice.scopeKey } },
  orderBy: { sequence: "asc" } });
  const incompatible = [active?.entry, ...alternatives].find((entry) => entry
    && decisionPayload.parse(entry.payload).decision.option !== choice.option);
  if (incompatible) await registerConflict(tx, scope, { scopeKey: choice.scopeKey, leftId: incompatible.id, rightId: entryId,
    description: "Resultados de turnos eligen alternativas incompatibles para una misma clave exclusiva." });
}

export async function resolveConflict(tx: Prisma.TransactionClient, scope: BoardScope, userId: string,
  command: z.infer<(typeof conflictCommands)[1]>) {
  const conflict = await tx.collaborationConflict.findFirst({ where: { ...scope, id: command.conflictId },
    include: { proposal: true } });
  if (!conflict?.proposal || conflict.status !== "RESOLUTION_PROPOSED" || conflict.proposalId !== command.proposalId)
    throw invalid("La propuesta de resolución ya no está vigente");
  const { candidateId, effectiveId, revision, publicationIds, disposition, combinedOption } = z.object({
    candidateId: key.nullable(), effectiveId: key.nullable(), revision: z.number().int().default(1),
    publicationIds: z.array(key).min(2), disposition: z.enum(["SELECT", "REJECT_ALL", "COMBINE", "PARTIAL"]).default("SELECT"),
    combinedOption: key.optional(), constraintsSatisfied: z.literal(true) }).parse(conflict.proposal.payload);
  const { ids } = conflictMembers(conflict);
  if (revision !== conflict.revision || JSON.stringify([...publicationIds].sort()) !== JSON.stringify(ids)
    || (candidateId && !ids.includes(candidateId))) throw invalid("La recomendación está fuera de la revisión vigente");
  const slot = { boardId: scope.boardId, scopeKey: conflict.scopeKey };
  const current = await tx.collaborationDecision.findUnique({ where: { boardId_scopeKey: slot } });
  if ((current?.entryId ?? null) !== effectiveId) throw invalid("La decisión vigente cambió desde la evaluación");
  if (command.approve && effectiveId && !ids.includes(effectiveId))
    throw invalid("La decisión vigente no fue evaluada");
  const candidate = candidateId ? await tx.collaborationEntry.findFirstOrThrow({ where: { ...scope, id: candidateId } }) : null;
  const decision = disposition === "SELECT" && candidate ? decisionPayload.parse(candidate.payload).decision
    : disposition === "COMBINE" && combinedOption ? { scopeKey: conflict.scopeKey, option: combinedOption } : null;
  const closes = command.approve && disposition !== "PARTIAL";
  const payload = { title: command.approve ? "Resolución autorizada" : "Resolución rechazada",
    content: command.approve ? "Decisión autorizada por OWNER." : "Propuesta devuelta a evaluación por OWNER.",
    candidateId, conflictId: conflict.id, supersedesId: closes ? effectiveId : null,
    revision, publicationIds, disposition, decision };
  const board = await tx.collaborationBoard.update({ where: { id: scope.boardId }, data: { revision: { increment: 1 } } });
  if (board.revision > 500) throw invalid("Límite del Blackboard");
  const entry = await tx.collaborationEntry.create({ data: { ...scope, sequence: board.revision,
    authorType: "USER", authorId: userId, kind: closes ? "DECISION" : "STATUS_UPDATE", visibility: "SHARED",
    correlationId: conflict.id, requestKey: `resolution-${conflict.proposal.id}`, requestDigest: digest(payload),
    replyToId: conflict.proposal.id, payload, evidence: z.array(z.json()).parse(conflict.proposal.evidence) } });
  if (closes && disposition === "REJECT_ALL") await tx.collaborationDecision.deleteMany({ where: slot });
  if (closes && decision) await tx.collaborationDecision.upsert({ where: { boardId_scopeKey: slot },
    create: { ...scope, ...slot, entryId: entry.id }, update: { entryId: entry.id } });
  return tx.collaborationConflict.update({ where: { id: conflict.id }, data: closes
    ? { status: "RESOLVED", resolvedById: userId, resolvedAt: new Date() }
    : { status: "OPEN", proposalId: null } });
}
