import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createEcosystem, getEcosystem, mutateEcosystem } from "../../apps/web/lib/server/ecosystems.js";
import { runClaimedAnalysis } from "../../apps/worker/src/analysis-runner.js";
import { claimNextAnalysis, claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.js";
import { runEcosystemAnalysis } from "../../apps/worker/src/ecosystem-runner.js";
import type { createPrismaClient } from "@multi-agent-platform/database";
import { analyzerFixtureDirectory, createAuthorizationDigest, verifyProjectRoot } from "@multi-agent-platform/project-analyzer";
import type { ExecutionEngine } from "@multi-agent-platform/opencode-adapter";

type Db = ReturnType<typeof createPrismaClient>;
export const scenarios = {
  a: {
    name: "Catálogo distribuido",
    projects: [["eco-a-client", "Frontend catálogo"], ["eco-a-core", "Backend catálogo"],
      ["eco-a-wrapper", "Adaptador de inventario"], ["eco-a-independent", "Planificador independiente"]],
    external: { name: "Inventario externo", endpoint: "https://stock.partner.test", category: "API de inventario" },
  },
  b: {
    name: "Pronóstico móvil",
    projects: [["eco-b-mobile", "Aplicación móvil"], ["eco-b-forecast", "Servicio Python"],
      ["eco-b-shared", "Librería de formatos"], ["eco-b-data", "Servicio de datos"]],
    external: { name: "Mensajería externa", endpoint: "https://messages.forecast.test", category: "Eventos" },
  },
} as const;

export async function cleanupEcosystems(database: Db, workspaceIds: string[]) {
  const where = { workspaceId: { in: workspaceIds } };
  await database.ecosystemDependencyRevision.deleteMany({ where: { dependency: where } });
  await database.ecosystemDependency.deleteMany({ where });
  await database.ecosystemAnalysis.deleteMany({ where });
  await database.ecosystemNode.deleteMany({ where });
  await database.externalSystem.deleteMany({ where });
  await database.ecosystem.deleteMany({ where });
}

export async function setupEcosystem(database: Db, scenario: keyof typeof scenarios) {
  const config = scenarios[scenario];
  const suffix = randomUUID();
  const ownerId = `eco-owner-${suffix}`;
  const memberId = `eco-member-${suffix}`;
  const machineId = randomUUID();
  const workerId = `eco-worker-${suffix}`;
  await database.user.createMany({ data: [ownerId, memberId].map((id) => ({ id, name: id, email: `${id}@example.test` })) });
  const workspace = await database.workspace.create({ data: {
    name: config.name, slug: `eco-${suffix}`, memberships: { create: [
      { userId: ownerId, role: "OWNER" }, { userId: memberId, role: "MEMBER" },
    ] },
  } });
  const workspaceId = workspace.id;
  await database.localMachine.create({ data: { id: machineId, name: "Fixture Ecosystem", platform: process.platform } });
  const ecosystem = await createEcosystem(ownerId, workspaceId, { name: config.name, slug: `ecosystem-${scenario}` }, database);
  const mutate = (command: unknown) => mutateEcosystem(ownerId, ecosystem.id, command, database);
  const detail = () => getEcosystem(ownerId, ecosystem.id, database);
  async function addProject(key: string, name: string) {
    const root = resolve(analyzerFixtureDirectory, key);
    const verified = await verifyProjectRoot(root);
    const project = await database.project.create({ data: {
      workspaceId, name, slug: key, localPath: root, normalizedPath: root.toLowerCase(),
    } });
    const location = await database.projectLocation.create({ data: {
      workspaceId, projectId: project.id, machineId, registeredPath: root, platform: process.platform, status: "VERIFIED",
      canonicalPath: verified.canonicalPath, verificationDigest: verified.verificationDigest, verifiedAt: new Date(),
    } });
    const authorizedAt = new Date();
    const scopes = ["VERIFY_LOCATION", "INVENTORY_FILES", "READ_ALLOWED_FILES", "ANALYZE_ALLOWED_INFORMATION",
      "TRANSMIT_SANITIZED_EVIDENCE"] as const;
    const grantId = randomUUID();
    const grant = await database.projectAccessGrant.create({ data: {
      id: grantId, workspaceId, projectId: project.id, locationId: location.id, requestedById: ownerId, authorizedById: ownerId,
      status: "ACTIVE", scopes: [...scopes], allowAiProcessing: true, authorizedAt,
      authorizationDigest: createAuthorizationDigest({ grantId, machineId, canonicalPath: verified.canonicalPath,
        verificationDigest: verified.verificationDigest, scopes: [...scopes], authorizedAt }),
    } });
    await mutate({ action: "associate", projectId: project.id });
    const attributes = { workspaceId, projectId: project.id, locationId: location.id, accessGrantId: grant.id,
      requestedById: ownerId, mode: "LOCAL_INVENTORY" as const, limitations: [] };
    const enqueue = (version: number) => database.projectAnalysis.create({ data: { ...attributes, version } });
    return { project, grant, enqueue };
  }
  async function runReport(key: string, name: string) {
    const fixture = await addProject(key, name);
    const queued = await fixture.enqueue(1);
    const claim = await claimNextAnalysis(workerId, database, new Date(), machineId);
    if (claim?.id !== queued.id) throw new Error("No se reclamó el inventario de fixture esperado");
    await runClaimedAnalysis({ claim, database, workerId, machineId });
    const report = await database.projectAnalysis.findUniqueOrThrow({ where: { id: claim.id } });
    if (report.status !== "COMPLETED") throw new Error(`Inventario de fixture no completado: ${report.errorCode}`);
    return { ...fixture, report };
  }
  async function runReports() {
    const projects = [];
    for (const [key, name] of config.projects) projects.push(await runReport(key, name));
    await mutate({ action: "registerExternal", data: config.external });
    return projects;
  }
  async function claimOne() {
    const claim = await claimNextWorkerAnalysis(workerId, database, machineId);
    if (!claim || !("kind" in claim)) throw new Error("No se reclamó el análisis de ecosistema esperado");
    return claim;
  }
  async function run(engine?: ExecutionEngine, promptLimit?: number) {
    const claim = await claimOne();
    const timer = setInterval(() => {
      void renewLease(claim, workerId, database).catch(() => undefined);
    }, 10_000);
    try {
      await runEcosystemAnalysis({ claim, machineId, database, ...(engine ? { engine } : {}),
        ...(promptLimit === undefined ? {} : { promptLimit }) });
    } finally { clearInterval(timer); }
    return database.ecosystemAnalysis.findUniqueOrThrow({ where: { id: claim.id } });
  }
  async function cleanup() {
    await cleanupEcosystems(database, [workspaceId]);
    await database.projectAnalysis.deleteMany({ where: { workspaceId } });
    await database.projectAccessGrant.deleteMany({ where: { workspaceId } });
    await database.projectLocation.deleteMany({ where: { workspaceId } });
    await database.project.deleteMany({ where: { workspaceId } });
    await database.workspaceMembership.deleteMany({ where: { workspaceId } });
    await database.workspace.delete({ where: { id: workspaceId } });
    await database.localMachine.delete({ where: { id: machineId } });
    await database.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
  }
  return { ecosystem, workspaceId, ownerId, memberId, machineId, workerId, mutate, detail, addProject, runReport, runReports, claimOne, run, cleanup };
}
