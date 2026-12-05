import { getPrisma, Prisma } from "@multi-agent-platform/database";
import { assertDelegationGraph, capabilities, compileTeam, digest, instructionWarnings, safeIdentifier, safeInstruction } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { requireActiveMembership, requireWorkspaceOwner } from "./memberships.ts";
import { isPrismaUniqueError, ServiceError } from "./errors.ts";

const id = z.string().min(1).max(150);
const slug = z.string().refine(safeIdentifier);
const kind = z.enum(["PRIMARY", "SUBAGENT", "BOTH", "SKILL"]);
const text = (max: number) => z.string().trim().max(max).refine(safeInstruction);
const content = z.object({
  name: text(120).refine(Boolean), description: text(500).default(""), objective: text(800).default(""),
  instructions: text(10000).default(""), responsibilities: text(2000).default(""), restrictions: text(2000).default(""),
  category: text(100).default(""), license: text(120).default(""), changeSummary: text(500).default(""),
  requested: z.array(z.enum(capabilities)).max(capabilities.length).default([]),
  model: z.string().max(160).regex(/^[\w.-]+\/[\w./:-]+$/u).nullable().default(null),
}).strict();
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), kind, slug, projectId: id.optional(), content }).strict(),
  z.object({ action: z.literal("importSkill"), slug, projectId: id.optional(), reference: z.url({ protocol: /^https$/u }),
    revision: text(120), markdown: z.string().max(12000) }).strict(),
  z.object({ action: z.literal("draft"), definitionId: id, content }).strict(),
  z.object({ action: z.literal("duplicate"), definitionId: id, versionId: id, slug }).strict(),
  z.object({ action: z.literal("restore"), definitionId: id, versionId: id }).strict(),
  z.object({ action: z.literal("publish"), definitionId: id, versionId: id, reviewed: z.literal(true) }).strict(),
  z.object({ action: z.literal("status"), definitionId: id, status: z.enum(["DISABLED", "ARCHIVED", "ACTIVE"]) }).strict(),
  z.object({ action: z.literal("assign"), projectId: id, definitionId: id, versionId: id, enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("skill"), projectId: id, assignmentId: id, definitionId: id, versionId: id,
    enabled: z.boolean(), position: z.number().int().min(0).max(100).default(0) }).strict(),
  z.object({ action: z.literal("delegate"), projectId: id, fromId: id, toId: id,
    enabled: z.boolean(), purpose: text(500), restrictions: text(500).default("") }).strict(),
  z.object({ action: z.literal("materialize"), projectId: id, analysisId: id, items: z.array(z.object({
    reference: id, slug: slug.optional(), reuseId: id.optional(), content: content.optional(),
  }).strict()).min(1).max(20) }).strict(),
  z.object({ action: z.literal("manifest"), projectId: id }).strict(),
]);

const missing = () => new ServiceError("NOT_FOUND", "Recurso no disponible en este Workspace", 404);
const invalid = (message: string) => new ServiceError("CONFLICT", message, 409);
type Content = z.output<typeof content>;
type Tx = Prisma.TransactionClient;
type Db = ReturnType<typeof getPrisma>;
type ModelCheck = (model: string) => Promise<unknown>;

function validateKind(type: z.output<typeof kind>, value: Content) {
  if (new Set(value.requested).size !== value.requested.length
    || (type === "SKILL" && value.model !== null)) throw invalid("Configuración incompatible con el tipo");
}

async function recommendations(tx: Tx, workspaceId: string, projectId: string, analysisId?: string) {
  const report = await tx.projectAnalysis.findFirst({
    where: { workspaceId, projectId, status: { in: ["COMPLETED", "PARTIAL"] }, ...(analysisId ? { id: analysisId } : {}) },
    orderBy: { version: "desc" },
    select: { id: true, version: true, report: true, agentRecommendations: true, skillRecommendations: true,
      evidences: { select: { id: true, relativePath: true, digest: true } } },
  });
  if (!report) return null;
  const newest = await tx.projectAnalysis.findFirst({
    where: { workspaceId, projectId, status: { in: ["COMPLETED", "PARTIAL"] } },
    orderBy: { version: "desc" }, select: { id: true },
  });
  const project = await tx.project.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id: projectId } }, select: { analysisStatus: true } });
  const byEvidence = (ids: string[]) => ids.flatMap((v) => report.evidences.filter((item) => item.id === v
    || item.id === `${report.id}-${v}` || item.relativePath === v));
  const detected = z.object({ existingAgents: z.array(z.string()).optional(), existingSkills: z.array(z.string()).optional() }).safeParse(report.report).data;
  const entries = [
    ...report.agentRecommendations.filter((row) => kind.safeParse(row.kind).success).map((row) => ({
      reference: `agent:${row.id}`, slug: row.identifier, kind: kind.parse(row.kind), source: "ANALYZER_RECOMMENDATION" as const,
      evidence: byEvidence(row.evidenceIds), original: row,
      content: content.parse({ name: row.name, objective: row.objective, description: row.objective.slice(0, 500),
        responsibilities: row.responsibilities.join("\n").slice(0, 2000), restrictions: row.restrictions.join("\n").slice(0, 2000) }),
    })),
    ...report.skillRecommendations.map((row) => ({
      reference: `skill:${row.id}`, slug: row.identifier, kind: "SKILL" as const, source: "ANALYZER_RECOMMENDATION" as const,
      evidence: byEvidence(row.evidenceIds), original: row,
      content: content.parse({ name: row.name, description: row.objective.slice(0, 500), category: row.domain,
        instructions: row.requirements.join("\n"), restrictions: row.restrictions.join("\n").slice(0, 2000) }),
    })),
    ...([["PRIMARY", detected?.existingAgents], ["SKILL", detected?.existingSkills]] as const)
      .flatMap(([itemKind, paths]) => (paths ?? []).slice(0, 30).map((file) => ({
        reference: `detected:${digest([itemKind, file])}`, slug: `detected-${digest(file).slice(0, 12)}`,
        kind: itemKind, source: "EXISTING_PROJECT" as const, evidence: byEvidence([file]),
        original: { file, limitation: "Indicador de inventario; tipo real, instrucciones y permisos sin verificar." },
        content: content.parse({ name: file.split("/").at(-1)?.slice(0, 120) ?? "Indicador" }),
      }))),
  ];
  return { id: report.id, version: report.version, outdated: newest?.id !== report.id || project.analysisStatus === "OUTDATED", entries };
}

const assignmentInclude = { version: { include: { definition: true } }, skills: {
  orderBy: [{ position: "asc" as const }, { id: "asc" as const }], include: { version: { include: { definition: true } } },
} } satisfies Prisma.SpecialistAssignmentInclude;

export async function specialistView(userId: string, workspaceId: string, options: { projectId?: string; analysisId?: string } = {}, db = getPrisma()) {
  return db.$transaction(async (tx) => {
    const { role } = await requireActiveMembership(userId, workspaceId, tx);
    if (options.projectId && !await tx.project.count({ where: { workspaceId, id: options.projectId } })) throw missing();
    const rows = await tx.specialistDefinition.findMany({
      where: { workspaceId }, orderBy: { slug: "asc" },
      include: { versions: { orderBy: { version: "desc" } }, materializations: { select: { analysisId: true, reference: true } } },
    });
    const definitions = rows.map((row) => ({ ...row, versions: row.versions.map((version) => {
      const value = content.parse(version.content);
      return { ...version, warnings: instructionWarnings(`${value.instructions}\n${value.restrictions}`) };
    }) }));
    const projects = await tx.project.findMany({ where: { workspaceId }, select: { id: true, name: true, status: true } });
    const assignments = await tx.specialistAssignment.findMany({ where: { workspaceId }, include: assignmentInclude });
    const delegations = await tx.specialistDelegation.findMany({ where: { workspaceId, ...(options.projectId ? { projectId: options.projectId } : {}) } });
    const manifests = options.projectId ? await tx.teamManifest.findMany({
      where: { workspaceId, projectId: options.projectId }, orderBy: { createdAt: "desc" }, take: 15,
    }) : [];
    const manifestStates = manifests.map((manifest) => {
      const recorded = z.object({ agents: z.array(z.object({ assignmentId: id, versionId: id,
        skills: z.array(z.object({ definitionId: id, versionId: id })) })),
        delegations: z.array(z.object({ fromId: id, toId: id, purpose: z.string(), restrictions: z.string() })),
      }).safeParse(manifest.document).data;
      const current = assignments.filter((row) => row.enabled && row.projectId === manifest.projectId)
        .map((row) => ({ assignmentId: row.id, versionId: row.versionId, skills: row.skills.filter(({ enabled }) => enabled)
          .map(({ definitionId, versionId }) => ({ definitionId, versionId })) })).sort((a, b) => a.assignmentId.localeCompare(b.assignmentId));
      const edges = delegations.filter((row) => row.enabled && row.projectId === manifest.projectId)
        .sort((a, b) => a.id.localeCompare(b.id)).map(({ fromId, toId, purpose, restrictions }) => ({ fromId, toId, purpose, restrictions }));
      const validation = !recorded || digest(manifest.document) !== manifest.digest ? "INVALID"
        : digest(recorded) !== digest({ agents: current, delegations: edges }) ? "STALE" : "VALID";
      return { ...manifest, validation };
    });
    const analysis = options.projectId ? await recommendations(tx, workspaceId, options.projectId, options.analysisId) : null;
    if (options.analysisId && !analysis) throw missing();
    return { role, definitions, projects, assignments, delegations, manifests: manifestStates, analysis };
  }, { isolationLevel: "RepeatableRead" });
}

export async function changeSpecialists(userId: string, workspaceId: string, raw: unknown, db: Db = getPrisma(), checkModel?: ModelCheck) {
  const cmd = command.parse(raw);
  try {
    return await db.$transaction(async (tx) => {
      await requireWorkspaceOwner(userId, workspaceId, tx);
      await tx.$queryRaw`SELECT id FROM "workspace" WHERE id = ${workspaceId} FOR UPDATE`;
      const project = async (projectId: string) => {
        if (!await tx.project.count({ where: { workspaceId, id: projectId, status: "ACTIVE" } })) throw missing();
      };
      const definition = async (definitionId: string) => {
        const row = await tx.specialistDefinition.findUnique({ where: { workspaceId_id: { workspaceId, id: definitionId } } });
        if (!row) throw missing();
        return row;
      };
      const version = async (definitionId: string, versionId: string) => {
        const row = await tx.specialistVersion.findUnique({ where: { workspaceId_definitionId_id: { workspaceId, definitionId, id: versionId } }, include: { definition: true } });
        if (!row) throw missing();
        return row;
      };
      const log = (targetId: string, detail: Prisma.InputJsonValue) =>
        tx.specialistEvent.create({ data: { workspaceId, actorId: userId, targetId, action: cmd.action, detail } });
      async function append(definitionId: string, value: Content, published: boolean) {
        const latest = await tx.specialistVersion.aggregate({ where: { workspaceId, definitionId }, _max: { version: true } });
        if ((latest._max.version ?? 0) >= 100) throw invalid("Límite de versiones alcanzado");
        const record = await tx.specialistVersion.create({ data: { workspaceId, definitionId, authorId: userId,
          version: (latest._max.version ?? 0) + 1, published, content: value, digest: digest(value) } });
        await log(definitionId, { versionId: record.id, digest: record.digest, published });
        return record;
      }
      async function create(data: { slug: string; kind: z.output<typeof kind>; projectId?: string | undefined; content: Content },
        source: "MANUAL" | "IMPORTED" | "ANALYZER_RECOMMENDATION" | "EXISTING_PROJECT" = "MANUAL",
        provenance: Prisma.InputJsonObject = {}) {
        if (data.projectId) await project(data.projectId);
        if (await tx.specialistDefinition.count({ where: { workspaceId } }) >= 300) throw invalid("Límite de definiciones alcanzado");
        validateKind(data.kind, data.content);
        const row = await tx.specialistDefinition.create({ data: { workspaceId, createdById: userId,
          slug: slug.parse(data.slug), kind: data.kind, projectId: data.projectId ?? null, source, provenance } });
        await append(row.id, data.content, false);
        return row;
      }
      async function checkedVersion(definitionId: string, versionId: string, projectId: string, forSkill: boolean, enabled: boolean) {
        const pinned = await version(definitionId, versionId);
        const row = pinned.definition;
        if ((row.kind === "SKILL") !== forSkill || (row.projectId !== null && row.projectId !== projectId)) throw missing();
        if (!pinned.published || (enabled && row.status !== "ACTIVE")) throw invalid("Se requiere una versión publicada y activa");
        return pinned;
      }
      const assignment = async (projectId: string, assignmentId: string) => {
        const row = await tx.specialistAssignment.findUnique({ where: { workspaceId_projectId_id: { workspaceId, projectId, id: assignmentId } }, include: assignmentInclude });
        if (!row) throw missing();
        return row;
      };
      switch (cmd.action) {
        case "create": return create(cmd);
        case "importSkill": {
          const url = new URL(cmd.reference);
          if (url.username || url.password || url.search || url.hash) throw invalid("Referencia HTTPS sin credenciales, parámetros o fragmentos");
          const imported = /^---\r?\nname: ([^\r\n]+)\r?\ndescription: ([^\r\n]+)\r?\n---\r?\n([\s\S]*)$/u.exec(cmd.markdown);
          if (!imported) throw invalid("SKILL.md debe empezar con name y description, sin directivas adicionales");
          const value = content.parse({ name: imported[1], description: imported[2], instructions: imported[3] });
          return create({ ...cmd, kind: "SKILL", content: value }, "IMPORTED",
            { reference: url.href, revision: cmd.revision, originalDigest: digest(cmd.markdown), licenseVerified: false });
        }
        case "duplicate": {
          const selected = await version(cmd.definitionId, cmd.versionId);
          return create({ slug: cmd.slug, kind: selected.definition.kind, projectId: selected.definition.projectId ?? undefined,
            content: content.parse(selected.content) }, "MANUAL", { copiedFrom: selected.id });
        }
        case "draft":
        case "restore":
        case "publish": {
          const row = await definition(cmd.definitionId);
          if (row.status === "ARCHIVED") throw invalid("Definición archivada");
          const selected = cmd.action === "draft" ? null : await version(row.id, cmd.versionId);
          const value = cmd.action === "draft" ? cmd.content : content.parse(selected?.content);
          validateKind(row.kind, value);
          if (cmd.action === "publish") {
            if (selected?.published || !value.instructions || (row.kind === "SKILL" && !value.description))
              throw invalid("Revise un borrador con instrucciones y descripción de skill");
            if (value.model) {
              if (!checkModel) throw invalid("Catálogo de modelos no disponible");
              await checkModel(value.model);
            }
            await tx.specialistDefinition.update({ where: { id: row.id }, data: { status: "ACTIVE" } });
          }
          return append(row.id, value, cmd.action === "publish");
        }
        case "status": {
          const row = await definition(cmd.definitionId);
          if (row.status === "ARCHIVED" || (cmd.status === "ACTIVE" && !await tx.specialistVersion.count({
            where: { workspaceId, definitionId: row.id, published: true },
          }))) throw invalid("Transición no permitida");
          if (cmd.status !== "ACTIVE") {
            await tx.specialistDelegation.updateMany({ where: { workspaceId, OR: [
              { from: { definitionId: row.id } }, { to: { definitionId: row.id } },
            ] }, data: { enabled: false } });
            await tx.specialistAssignment.updateMany({ where: { workspaceId, definitionId: row.id }, data: { enabled: false } });
            await tx.specialistSkillLink.updateMany({ where: { workspaceId, definitionId: row.id }, data: { enabled: false } });
          }
          await log(row.id, { before: row.status, after: cmd.status });
          return tx.specialistDefinition.update({ where: { id: row.id }, data: {
            status: cmd.status, archivedAt: cmd.status === "ARCHIVED" ? new Date() : null,
          } });
        }
        case "assign": {
          await project(cmd.projectId);
          await checkedVersion(cmd.definitionId, cmd.versionId, cmd.projectId, false, cmd.enabled);
          const previous = await tx.specialistAssignment.findUnique({ where: { projectId_definitionId: {
            projectId: cmd.projectId, definitionId: cmd.definitionId,
          } } });
          if (!previous && await tx.specialistAssignment.count({ where: { workspaceId, projectId: cmd.projectId } }) >= 40)
            throw invalid("Límite de equipo alcanzado");
          const values = { versionId: cmd.versionId, enabled: cmd.enabled };
          const row = await tx.specialistAssignment.upsert({ where: { projectId_definitionId: {
            projectId: cmd.projectId, definitionId: cmd.definitionId,
          } }, create: { workspaceId, projectId: cmd.projectId, definitionId: cmd.definitionId, ...values }, update: values });
          if (!cmd.enabled || (previous && previous.versionId !== cmd.versionId)) await tx.specialistDelegation.updateMany({
            where: { workspaceId, projectId: cmd.projectId, OR: [{ fromId: row.id }, { toId: row.id }] }, data: { enabled: false },
          });
          await log(row.id, { before: previous?.versionId ?? null, ...values });
          return row;
        }
        case "skill": {
          await project(cmd.projectId);
          const agent = await assignment(cmd.projectId, cmd.assignmentId);
          await checkedVersion(cmd.definitionId, cmd.versionId, cmd.projectId, true, cmd.enabled);
          if (cmd.enabled && (!agent.enabled || agent.version.definition.status !== "ACTIVE")) throw invalid("Agente deshabilitado");
          const values = { versionId: cmd.versionId, enabled: cmd.enabled, position: cmd.position };
          const key = { assignmentId: cmd.assignmentId, definitionId: cmd.definitionId };
          if (!await tx.specialistSkillLink.count({ where: key })
            && await tx.specialistSkillLink.count({ where: { assignmentId: cmd.assignmentId } }) >= 20) throw invalid("Límite de skills alcanzado");
          const row = await tx.specialistSkillLink.upsert({ where: { assignmentId_definitionId: key },
            create: { ...key, ...values, workspaceId, projectId: cmd.projectId }, update: values });
          await log(row.id, values);
          return row;
        }
        case "delegate": {
          await project(cmd.projectId);
          const from = await assignment(cmd.projectId, cmd.fromId);
          const to = await assignment(cmd.projectId, cmd.toId);
          if (from.id === to.id || (cmd.enabled && (!from.enabled || !to.enabled || to.version.definition.kind === "PRIMARY"
            || from.version.definition.status !== "ACTIVE" || to.version.definition.status !== "ACTIVE"))) throw invalid("Delegación no permitida");
          if (cmd.enabled) {
            const edges = await tx.specialistDelegation.findMany({ where: { workspaceId, projectId: cmd.projectId, enabled: true } });
            try { assertDelegationGraph([...edges, cmd]); } catch { throw invalid("Ciclo o profundidad de delegación no permitida"); }
            const requested = content.parse(from.version.content).requested;
            if (content.parse(to.version.content).requested.some((capability) => !requested.includes(capability)))
              throw invalid("El destinatario solicita capacidades que no tiene el delegador");
          }
          const key = { projectId: cmd.projectId, fromId: cmd.fromId, toId: cmd.toId };
          const values = { purpose: cmd.purpose, restrictions: cmd.restrictions, enabled: cmd.enabled };
          const row = await tx.specialistDelegation.upsert({ where: { projectId_fromId_toId: key },
            update: values, create: { workspaceId, ...key, ...values } });
          await log(row.id, values);
          return row;
        }
        case "materialize": {
          await project(cmd.projectId);
          const report = await recommendations(tx, workspaceId, cmd.projectId, cmd.analysisId);
          if (!report) throw missing();
          const results = [];
          for (const item of cmd.items) {
            const entry = report.entries.find(({ reference }) => reference === item.reference);
            if (!entry) throw missing();
            const key = { workspaceId, analysisId: report.id, reference: entry.reference };
            const previous = await tx.specialistMaterialization.findUnique({ where: { workspaceId_analysisId_reference: key } });
            if (previous) { results.push(previous); continue; }
            if (report.outdated) throw invalid("Informe desactualizado; revise un informe vigente");
            if (entry.source !== "EXISTING_PROJECT" && (!entry.evidence.length || ("evidenceIds" in entry.original
              && entry.original.evidenceIds.some((reference) => !entry.evidence.some((ref) =>
                ref.id === reference || ref.id === `${report.id}-${reference}` || ref.relativePath === reference)))))
              throw invalid("La recomendación no tiene evidencia verificable");
            const provenance = { projectId: cmd.projectId, analysisId: report.id, analysisVersion: report.version,
              original: JSON.parse(JSON.stringify(entry.original)) as Prisma.InputJsonObject, evidence: entry.evidence,
              acceptedBy: userId, acceptedAt: new Date().toISOString() };
            const row = item.reuseId ? await definition(item.reuseId) : await create({
              slug: item.slug ?? entry.slug, kind: entry.kind, projectId: cmd.projectId, content: item.content ?? entry.content,
            }, entry.source, provenance);
            if (row.kind !== entry.kind || (row.projectId && row.projectId !== cmd.projectId) || row.status === "ARCHIVED") throw missing();
            const accepted = await tx.specialistMaterialization.create({ data: { ...key, definitionId: row.id, provenance } });
            await log(row.id, { materializationId: accepted.id, reused: Boolean(item.reuseId) });
            results.push(accepted);
          }
          return { items: results };
        }
        case "manifest": {
          await project(cmd.projectId);
          const rows = await tx.specialistAssignment.findMany({ where: { workspaceId, projectId: cmd.projectId, enabled: true },
            orderBy: { id: "asc" }, include: assignmentInclude });
          const agents = rows.map((row) => {
            const selected = row.version;
            if (!selected.published || selected.definition.status !== "ACTIVE" || selected.definition.kind === "SKILL")
              throw invalid("Configuración de agente no vigente");
            const value = content.parse(selected.content);
            const skills = row.skills.filter(({ enabled }) => enabled).map(({ version: pin }) => {
              if (!pin.published || pin.definition.status !== "ACTIVE" || pin.definition.kind !== "SKILL"
                || (pin.definition.projectId !== null && pin.definition.projectId !== cmd.projectId)) throw invalid("Skill incompatible");
              const detail = content.parse(pin.content);
              return { slug: pin.definition.slug, name: detail.name, description: detail.description, instructions: detail.instructions,
                definitionId: pin.definition.id, versionId: pin.id, version: pin.version, digest: pin.digest };
            });
            const agentKind = selected.definition.kind;
            return { assignmentId: row.id, definitionId: row.definitionId, versionId: selected.id, version: selected.version,
              digest: selected.digest, slug: selected.definition.slug, kind: agentKind,
              name: value.name, description: value.description, instructions: value.instructions,
              model: value.model, requested: value.requested, skills };
          });
          for (const agent of agents) if (agent.model) {
            if (!checkModel) throw invalid("Catálogo de modelos no disponible");
            await checkModel(agent.model);
          }
          const assignments = new Set(agents.map(({ assignmentId }) => assignmentId));
          const delegations = (await tx.specialistDelegation.findMany({ where: { workspaceId, projectId: cmd.projectId, enabled: true },
            orderBy: { id: "asc" }, select: { fromId: true, toId: true, purpose: true, restrictions: true } }))
            .filter(({ fromId, toId }) => assignments.has(fromId) && assignments.has(toId));
          assertDelegationGraph(delegations);
          const compiled = compileTeam({ agents });
          const body = { workspaceId, projectId: cmd.projectId, agents, delegations, compiled, validation: "VALID_STATIC" };
          const fingerprint = digest(body);
          return tx.teamManifest.upsert({ where: { projectId_digest: { projectId: cmd.projectId, digest: fingerprint } },
            create: { workspaceId, projectId: cmd.projectId, digest: fingerprint, document: body }, update: {} });
        }
      }
    }, { isolationLevel: "Serializable", timeout: 20000 });
  } catch (error) {
    if (isPrismaUniqueError(error) || (error as { code?: string })?.code === "P2034") throw invalid("Registro duplicado o modificado concurrentemente");
    throw error;
  }
}

export async function specialistMetrics(workspaceId: string, db = getPrisma()) {
  const [defs, links, assigned, pendingAgents, pendingSkills, accepted] = await Promise.all([
    db.specialistDefinition.findMany({ where: { workspaceId, status: { not: "ARCHIVED" } }, select: { kind: true, status: true } }),
    db.specialistSkillLink.count({ where: { workspaceId, enabled: true, assignment: { enabled: true, project: { status: "ACTIVE" } } } }),
    db.specialistAssignment.findMany({ where: { workspaceId, enabled: true, project: { status: "ACTIVE" } }, distinct: ["projectId"], select: { projectId: true } }),
    db.agentRecommendation.findMany({ where: { analysis: { workspaceId, project: { status: "ACTIVE" } } }, select: { id: true, analysisId: true } }),
    db.skillRecommendation.findMany({ where: { analysis: { workspaceId, project: { status: "ACTIVE" } } }, select: { id: true, analysisId: true } }),
    db.specialistMaterialization.findMany({ where: { workspaceId }, select: { analysisId: true, reference: true } }),
  ]);
  const seen = new Set(accepted.map(({ analysisId, reference }) => `${analysisId}:${reference}`));
  const agents = defs.filter(({ kind }) => kind !== "SKILL");
  return { configured: agents.length, primary: agents.filter(({ kind }) => kind !== "SUBAGENT").length,
    subagents: agents.filter(({ kind }) => kind !== "PRIMARY").length,
    active: agents.filter(({ status }) => status === "ACTIVE").length,
    skills: defs.filter(({ kind, status }) => kind === "SKILL" && status === "ACTIVE").length,
    links, teams: assigned.length,
    pending: pendingAgents.filter(({ id, analysisId }) => !seen.has(`${analysisId}:agent:${id}`)).length
      + pendingSkills.filter(({ id, analysisId }) => !seen.has(`${analysisId}:skill:${id}`)).length };
}

export async function projectSpecialistSummaries(userId: string, workspaceId: string, projectIds: string[], db = getPrisma()) {
  await requireActiveMembership(userId, workspaceId, db);
  const assigned = await db.specialistAssignment.findMany({ where: { workspaceId, projectId: { in: projectIds }, enabled: true },
    orderBy: { id: "asc" }, include: assignmentInclude });
  return projectIds.map((projectId) => ({ projectId, agents: assigned.filter((row) => row.projectId === projectId).map((row) => ({
    name: content.parse(row.version.content).name, kind: row.version.definition.kind,
    objective: content.parse(row.version.content).objective,
    skills: row.skills.filter(({ enabled }) => enabled).map(({ version }) => content.parse(version.content).name),
  })) }));
}
