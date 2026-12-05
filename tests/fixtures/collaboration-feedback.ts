import type { getPrisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { changeTask } from "../../apps/web/lib/server/collaboration.ts";
import { changeSpecialists } from "../../apps/web/lib/server/specialists.ts";
import { enqueueFeedback } from "../../apps/web/lib/server/collaboration-feedback.ts";
import { setupEcosystem } from "./ecosystem.ts";
import { cleanupCollaboration } from "./collaboration.ts";
import { cleanupSpecialists } from "./specialists.ts";

export async function setupFeedback(db: ReturnType<typeof getPrisma>, projectCount = 1, extraAuthors = 0,
  options: { teamPerProject?: boolean; independent?: boolean; delegation?: boolean; explicitModel?: string } = {}) {
  const fixture = await setupEcosystem(db, options.independent ? "b" : "a");
  const { project, grant, enqueue } = options.independent
    ? await fixture.addProject("eco-b-shared", "Biblioteca de formatos")
    : await fixture.addProject("eco-a-core", "Catálogo de referencia");
  const observations = options.independent ? [{ artifact: "Biblioteca de formatos", constraint: "Conservar el orden de registros normalizados.",
    runtimeTestsExecuted: false }] : [{ artifact: "Contrato estático sintético de clasificación", field: "catalogCode",
    requiredWireType: "string", examples: ["0042", "A-17"], compatibility: "Conservar ceros iniciales y códigos alfanuméricos.",
    runtimeTraceCount: 0, runtimeTestsExecuted: false }];
  const relativePath = "fixture-contract.json";
  const { id: analysisId } = await enqueue(1);
  await db.projectAnalysis.update({ where: { id: analysisId }, data: { status: "COMPLETED", report: {
    integrations: [{ file: relativePath, observations }],
  } } });
  const evidence = await db.projectAnalysisEvidence.create({ data: { analysisId, kind: "SYNTHETIC_CONTRACT",
    relativePath, digest: digest(observations), summary: "Entrada sintética controlada; no se ejecutó una aplicación." } });
  const projects = [project];
  const extraEvidence: (typeof evidence)[] = [];
  for (const [slug, name] of [["eco-a-client", "Consumidor sintético"], ["eco-a-wrapper", "Adaptador sintético"]].slice(0, projectCount - 1)) {
    const extra = await fixture.addProject(slug!, name!);
    projects.push(extra.project);
    const details = [{ artifact: name!, expectation: "Los códigos con ceros iniciales se conservan como texto." }];
    const analysis = await extra.enqueue(1);
    await db.projectAnalysis.update({ where: { id: analysis.id }, data: { status: "COMPLETED",
      report: { integrations: [{ file: relativePath, observations: details }] } } });
    extraEvidence.push(await db.projectAnalysisEvidence.create({ data: { analysisId: analysis.id,
      kind: "SYNTHETIC_CONTRACT", relativePath, digest: digest(details), summary: "Observación estática sintética." } }));
  }
  const specialist = (body: unknown) => changeSpecialists(fixture.ownerId, fixture.workspaceId, body, db,
    options.explicitModel ? async (model) => {
      if (model !== options.explicitModel) throw new Error("MODEL_NOT_IN_SYNTHETIC_CATALOG");
    } : undefined);
  const command = (body: unknown) => changeTask(fixture.ownerId, fixture.workspaceId, body, db);
  const assignments: { id: string; manifestId: string; projectId: string; role: "SPECIALIST" | "VERIFIER" }[] = [];
  for (const [index, [slug, instructions]] of ([
    ["fixture-contract-author", "Eres responsable de un resultado técnico. Contrasta las observaciones y preserva las restricciones al corregir."],
    ["fixture-contract-reviewer", "Evalúas independientemente la solidez de las afirmaciones respecto a evidencia persistida. Distingue evidencia declarativa de runtime."],
    ...Array.from({ length: extraAuthors }, (_, index) => [`fixture-extra-author-${index + 1}`, "Propón alternativas sintéticas de decisión."] as const),
    ...Array.from({ length: options.teamPerProject ? (projectCount - 1) * 2 : 0 }, (_, index) =>
      [`fixture-project-specialist-${index + 1}`, "Evalúa el contrato estático y cita únicamente evidencia autorizada."] as const),
  ] as const).entries()) {
    const projectId = (options.teamPerProject ? projects[Math.floor(index / 2)] : projects[index] ?? project)!.id;
    const role = (options.teamPerProject ? index % 2 === 1 : index === 1) ? "VERIFIER" : "SPECIALIST";
    const definition = await specialist({ action: "create", slug, kind: options.delegation && index === 2 ? "BOTH" : "PRIMARY", projectId, content: {
      name: slug, description: "Especialista de contrato sintético", instructions,
      ...(index === 0 && options.explicitModel ? { model: options.explicitModel } : {}),
    } });
    const row = await db.specialistDefinition.findFirstOrThrow({ where: { workspaceId: fixture.workspaceId, slug }, include: { versions: true } });
    if (!definition) throw new Error("SPECIALIST_NOT_CREATED");
    await specialist({ action: "publish", definitionId: row.id, versionId: row.versions[0]!.id, reviewed: true });
    const version = await db.specialistVersion.findFirstOrThrow({ where: { definitionId: row.id, published: true } });
    await specialist({ action: "assign", projectId, definitionId: row.id, versionId: version.id, enabled: true });
    assignments.push({ ...await db.specialistAssignment.findFirstOrThrow({ where: { definitionId: row.id } }), manifestId: "", role });
  }
  if (options.delegation) await specialist({ action: "delegate", projectId: project.id, fromId: assignments[0]!.id,
    toId: assignments[2]!.id, purpose: "Contrastar el resultado estático.", enabled: true });
  for (const projectId of new Set(assignments.map((entry) => entry.projectId))) {
    await specialist({ action: "manifest", projectId });
    const chosen = await db.teamManifest.findFirstOrThrow({ where: { workspaceId: fixture.workspaceId, projectId } });
    for (const assignment of assignments.filter((entry) => entry.projectId === projectId)) assignment.manifestId = chosen.id;
  }
  const manifest = await db.teamManifest.findFirstOrThrow({ where: { workspaceId: fixture.workspaceId, projectId: project.id } });
  async function task(title: string, objective = "Evaluar compatibilidad del formato de clasificación.") {
    const created = await command({ action: "create", data: { title, objective,
      criteria: ["Respaldar conclusiones con las observaciones disponibles."], constraints: ["Conservar códigos alfanuméricos y ceros iniciales."],
      pattern: "SEQUENTIAL", projectIds: projects.map(({ id }) => id),
      ...(projectCount > 1 ? { ecosystemId: fixture.ecosystem.id } : {}) } });
    if (!created || !("id" in created)) throw new Error("TASK_NOT_CREATED");
    const taskId = created.id;
    for (const assignment of assignments) {
      await command({ action: "participant", taskId, assignmentId: assignment.id, manifestId: assignment.manifestId,
        role: assignment.role });
    }
    await command({ action: "transition", taskId, status: "READY" });
    const participants = await db.collaborationParticipant.findMany({ where: { taskId }, orderBy: { id: "asc" } });
    const responsibleId = participants.find(({ role, projectId }) => role === "SPECIALIST" && projectId === project.id)!.id;
    const verifierProjectId = projects[1]?.id ?? project.id;
    const verifierId = participants.find(({ role, projectId }) => role === "VERIFIER" && projectId === verifierProjectId)!.id;
    const publish = async (requestKey: string, content: string, kind = "FINDING", option?: string) => {
      await command({ action: "publish", taskId, data: { requestKey, content, title: "Entrada controlada del fixture", kind,
        ...(option ? { decision: { scopeKey: "catalog-code.wire-type", option } } : {}),
        evidence: [{ type: "PROJECT_EVIDENCE", id: evidence.id }] } });
      return db.collaborationEntry.findFirstOrThrow({ where: { taskId, requestKey } });
    };
    const start = (mode: "SEMANTIC_REVIEW" | "CONFLICT_REVIEW", targetId: string, promptLimit: number) =>
      enqueueFeedback({ taskId, workspaceId: fixture.workspaceId, userId: fixture.ownerId, machineId: fixture.machineId,
        consent: true, controlledOriginal: true, plan: { mode, targetId, responsibleId, verifierId,
          evidenceId: evidence.id, evidenceDigest: evidence.digest, promptLimit } }, db);
    const share = (participantId: string, evidenceId: string, revoke = false) =>
      command({ action: "shareEvidence", taskId, participantId, evidenceId, revoke });
    const startMulti = (targetId: string, ecosystemReports?: { id: string; digest: string }[]) => enqueueFeedback({
      taskId, workspaceId: fixture.workspaceId, userId: fixture.ownerId, machineId: fixture.machineId,
      consent: true, controlledOriginal: true, plan: { mode: "SEMANTIC_REVIEW", targetId, responsibleId, verifierId,
        evidenceId: evidence.id, evidenceDigest: evidence.digest, promptLimit: 5,
        additionalEvidence: extraEvidence.slice(0, 1).map(({ id, digest }) => ({ id, digest })),
        ...(ecosystemReports ? { ecosystemReports } : {}) },
    }, db);
    return { id: taskId, publish, start, share, startMulti, responsibleId, verifierId, participants };
  }
  async function draftTask(title: string, objective: string) {
    const created = await command({ action: "create", data: { title, objective, criteria: ["Separar lo comprobado de lo que requiere pruebas."],
      constraints: ["Usar solo evidencia estática autorizada."], pattern: "SEQUENTIAL", projectIds: [project.id],
      ecosystemId: fixture.ecosystem.id } });
    if (!created || !("id" in created)) throw new Error("TASK_NOT_CREATED");
    await command({ action: "transition", taskId: created.id, status: "READY" });
    return created.id;
  }
  const cleanup = async () => {
    await cleanupCollaboration(db, [fixture.workspaceId]);
    await cleanupSpecialists(db, [fixture.workspaceId]);
    await fixture.cleanup();
  };
  return { ...fixture, command, task, draftTask, evidence, grant, manifest, observations, cleanup, projects, extraEvidence };
}
