import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { config } from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import type { ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { runEcosystemAnalysis } from "../../apps/worker/src/ecosystem-runner.js";
import { runClaimedAnalysis } from "../../apps/worker/src/analysis-runner.js";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.js";
import { createEcosystem, getEcosystem, getEcosystemAnalysis, mutateEcosystem } from "../../apps/web/lib/server/ecosystems.js";
import { setupEcosystem } from "../fixtures/ecosystem.js";
import { recoveryEvidence, simulatedFamilyUsage, simulatedRecovery } from "../fixtures/provider-recovery.ts";

config({ path: resolve(import.meta.dirname, "../../.env"), override: false, quiet: true });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
let fixture: Awaited<ReturnType<typeof setupEcosystem>>;
let projects: Awaited<ReturnType<Awaited<ReturnType<typeof setupEcosystem>>["runReports"]>>;
const model = { providerID: "openai", id: "fixture-model" };
const graphRequest = { action: "analyze", data: { kind: "GRAPH", mode: "LOCAL_INVENTORY", scope: "EXPANDED" } };
const intelligent = { action: "analyze", data: { kind: "GRAPH", mode: "INTELLIGENT", scope: "EXPANDED", consent: true } };

function fakeEngine(run: ExecutionEngine["prompt"], interrupt?: ExecutionEngine["interrupt"]): ExecutionEngine {
  return {
    health: async () => ({ ready: true, version: "fixture" }),
    resolveModel: async () => ({ requested: "openai/fixture-model", source: "OPENCODE_MODEL", model, name: "Fixture", resolvedAt: new Date().toISOString() }),
    createSession: async (directory) => ({ id: randomUUID(), directory }),
    prompt: run, interrupt: interrupt ?? (async (sessionId) => ({ sessionId, interrupted: true })),
    isActive: async () => false,
    close: async () => undefined,
  };
}

beforeAll(async () => {
  fixture = await setupEcosystem(db, "b");
  projects = await fixture.runReports();
}, 40_000);

afterAll(async () => {
  if (fixture) await fixture.cleanup();
  await db.$disconnect();
});

describe.sequential("Ecosystem Analyzer sobre PostgreSQL _test", () => {
  it("crea vacío; aísla OWNER, MEMBER, workspace, asociaciones y nodos", async () => {
    const empty = await createEcosystem(fixture.ownerId, fixture.workspaceId, { name: "Vacío", slug: "empty" }, db);
    expect((await getEcosystem(fixture.memberId, empty.id, db)).snapshot.nodes).toEqual([]);
    await expect(createEcosystem(fixture.ownerId, fixture.workspaceId, { name: "Duplicado", slug: "empty" }, db)).rejects.toMatchObject({ status: 409 });
    await expect(mutateEcosystem(fixture.memberId, empty.id, { action: "archive" }, db)).rejects.toMatchObject({ status: 403 });
    const outsider = await db.user.create({ data: { id: randomUUID(), name: "Externo", email: `${randomUUID()}@example.test` } });
    try {
      await expect(getEcosystem(outsider.id, empty.id, db)).rejects.toMatchObject({ status: 404 });
    } finally { await db.user.delete({ where: { id: outsider.id } }); }
    const detail = await fixture.detail();
    const source = detail.snapshot.nodes[0]!;
    await expect(mutateEcosystem(fixture.ownerId, empty.id, { action: "declare", consumerId: source.id, providerId: source.id,
      data: { type: "personalizado" } }, db)).rejects.toMatchObject({ status: 404 });
    await expect(fixture.mutate({ action: "associate", projectId: projects[0]!.project.id })).rejects.toMatchObject({ status: 409 });
    await expect(db.ecosystemDependency.create({ data: { workspaceId: fixture.workspaceId, ecosystemId: empty.id,
      consumerId: source.id, providerId: source.id, type: "personalizado", source: "DECLARED", description: "", evidence: [] } }))
      .rejects.toMatchObject({ code: "P2003" });
    await mutateEcosystem(fixture.ownerId, empty.id, { action: "edit", data: { name: "Actualizado", slug: "empty" } }, db);
    await mutateEcosystem(fixture.ownerId, empty.id, { action: "archive" }, db);
    expect((await getEcosystem(fixture.memberId, empty.id, db)).ecosystem).toMatchObject({ name: "Actualizado", status: "ARCHIVED" });
  });

  it("sanitiza orígenes, edita sistemas y conserva las revisiones humanas", async () => {
    await expect(fixture.mutate({ action: "registerExternal", data: { name: "Mal", category: "QA", endpoint: "https://example.test/?access=secret" } })).rejects.toMatchObject({ name: "ZodError" });
    await expect(fixture.mutate({ action: "registerExternal", data: { name: "Mal", category: "QA", endpoint: "https://user:pw@example.test" } })).rejects.toMatchObject({ name: "ZodError" });
    const { snapshot } = await fixture.detail();
    const external = snapshot.nodes.find(({ kind }) => kind === "EXTERNAL")!;
    const mobile = snapshot.nodes.find(({ name }) => name === "Aplicación móvil")!;
    await fixture.mutate({ action: "editExternal", nodeId: external.id, data: {
      name: "Mensajería externa", category: "Bus personalizado", endpoint: "https://MESSAGES.FORECAST.TEST/",
    } });
    await fixture.mutate({ action: "declare", consumerId: mobile.id, providerId: external.id, data: { type: "Contrato personalizado" } });
    const relation = (await fixture.detail()).snapshot.edges[0]!;
    await fixture.mutate({ action: "review", relationId: relation.id, review: "CONFIRMED" });
    await fixture.mutate({ action: "review", relationId: relation.id, review: "REJECTED" });
    expect((await fixture.detail()).revisions.filter(({ dependencyId }) => dependencyId === relation.id)).toHaveLength(3);
  });

  it("contabiliza globalmente Project, Ecosystem e Impact y evita trabajos equivalentes", async () => {
    const graph = await fixture.mutate(graphRequest) as { id: string };
    expect(await fixture.mutate(graphRequest)).toMatchObject({ id: graph.id });
    const target = (await fixture.detail()).snapshot.nodes.find(({ name }) => name === "Servicio de datos")!;
    const impact = await fixture.mutate({ action: "analyze", data: {
      kind: "IMPACT", mode: "LOCAL_INVENTORY", targets: [target.id], scope: "EXPANDED",
    } }) as { id: string };
    const project = await projects[0]!.enqueue(2);
    await db.ecosystemAnalysis.update({ where: { id: graph.id }, data: { createdAt: new Date(0) } });
    const claims = await Promise.all([0, 1, 2].map((index) => claimNextWorkerAnalysis(`competing-${index}`, db, fixture.machineId)));
    expect(claims.filter(Boolean)).toHaveLength(2);
    const claimed = claims.flatMap((claim, index) => claim ? [{ claim, workerId: `competing-${index}` }] : []);
    for (const { claim, workerId } of claimed) expect(await renewLease(claim, workerId, db)).toBe(true);
    // Las reclamaciones son concurrentes; el orden de finalización del escenario debe ser explícito.
    const graphLease = claimed.find(({ claim }) => claim.id === graph.id);
    expect(graphLease).toBeDefined();
    await runEcosystemAnalysis({ claim: graphLease!.claim, machineId: fixture.machineId, database: db });
    const remainder = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    expect(remainder).not.toBeNull();
    for (const { claim, workerId } of [...claimed.filter(({ claim }) => claim.id !== graph.id),
      { claim: remainder!, workerId: fixture.workerId }]) {
      if ("kind" in claim) await runEcosystemAnalysis({ claim, machineId: fixture.machineId, database: db });
      else await runClaimedAnalysis({ claim, machineId: fixture.machineId, database: db, workerId });
    }
    expect(await db.projectAnalysis.findUnique({ where: { id: project.id } })).toMatchObject({ status: "COMPLETED" });
    expect(await getEcosystemAnalysis(fixture.memberId, fixture.ecosystem.id, graph.id, db)).toMatchObject({ status: "COMPLETED" });
    expect(await db.ecosystemAnalysis.findUnique({ where: { id: impact.id } })).toMatchObject({ status: "BLOCKED", errorCode: "INPUT_CHANGED" });
    const current = await fixture.detail();
    expect(current.snapshot.edges.filter(({ source }) => source === "DETECTED")).toHaveLength(4);
    expect(current.snapshot.edges.find(({ source }) => source === "DETECTED")?.evidence).not.toHaveLength(0);
  });

  it("rechaza evidencia inventada y deja sin nuevas dependencias una respuesta incoherente", async () => {
    const detail = await fixture.detail();
    const requests: string[] = [];
    await fixture.mutate(intelligent);
    const engine = fakeEngine(async (sessionId) => {
      requests.push(sessionId);
      return { sessionId, model, text: JSON.stringify({
        proposals: [{ consumerId: detail.snapshot.nodes[0]!.id, providerId: detail.snapshot.nodes[1]!.id, type: "inventado",
          description: "inventada", confidence: "HIGH", compatibility: "UNKNOWN", evidenceIds: ["other-workspace-fake"],
          contract: { protocol: "temporal", operation: "TEST" } }], findings: [], limitations: [],
      }) };
    });
    const result = await fixture.run(engine);
    expect(result).toMatchObject({ status: "FAILED", errorCode: "MODEL_CONTRACT_INVALID", leaseToken: null });
    expect(requests).toHaveLength(1);
    expect((await fixture.detail()).snapshot.edges).toHaveLength(detail.snapshot.edges.length);
  });

  it("reconcilia el lease, reutiliza etapas persistidas y bloquea 429 con Retry-After", async () => {
    let prompts = 0;
    const engine = fakeEngine(async (sessionId) => {
      prompts++;
      if (prompts === 2) throw Object.assign(new Error("rate"), { status: 429, retryAfterMs: 5_000 });
      return { sessionId, model, text: JSON.stringify({ proposals: [], findings: [], limitations: [] }) };
    });
    const job = await fixture.mutate(intelligent) as { id: string };
    const blocked = await fixture.run(engine);
    expect(blocked).toMatchObject({ id: job.id, status: "BLOCKED", errorCode: "OPENCODE_RATE_LIMIT", modelRequestCount: 2 });
    expect(blocked.checkpoint).toHaveProperty("ecosystem-analyst");
    const machine = await db.localMachine.findUniqueOrThrow({ where: { id: fixture.machineId } });
    expect(machine.providerRetryNotBefore?.getTime()).toBeGreaterThan(Date.now());
    await expect(fixture.mutate({ action: "resume", analysisId: job.id })).rejects.toMatchObject({ status: 409 });
    // El plazo transcurre sin enviar nuevas solicitudes al proveedor.
    await db.localMachine.update({ where: { id: fixture.machineId }, data: { providerRetryNotBefore: new Date(0) } });
    const usageBefore = await simulatedFamilyUsage(db, fixture.workspaceId, "ECOSYSTEM");
    expect(await simulatedRecovery(db, fixture.machineId, "fixture-other-model")).toBe(true);
    await expect(fixture.mutate({ action: "resume", analysisId: job.id })).rejects.toMatchObject({ status: 409 });
    expect(await simulatedRecovery(db, fixture.machineId, model.id)).toBe(false);
    await fixture.mutate({ action: "resume", analysisId: job.id });
    const previous = await fixture.claimOne();
    await db.ecosystemAnalysis.update({ where: { id: job.id }, data: { leaseExpiresAt: new Date(0) } });
    const recovered = await fixture.run(fakeEngine(async (sessionId) => {
      prompts++;
      return { sessionId, model, text: '{"verdicts":[],"limitations":[]}' };
    }));
    expect(recovered).toMatchObject({ id: job.id, status: "COMPLETED", modelRequestCount: 3, leaseToken: null });
    expect(recovered.events).toEqual(expect.arrayContaining([expect.objectContaining({ type: "stage.reused", role: "ecosystem-analyst" })]));
    expect(await renewLease(previous, fixture.workerId, db)).toBe(false);
    expect(prompts).toBe(3);
    const usageAfter = await simulatedFamilyUsage(db, fixture.workspaceId, "ECOSYSTEM");
    expect(usageAfter.reserved - usageBefore.reserved).toBe(1);
    expect(usageAfter.recoveries - usageBefore.recoveries).toBe(1);
    expect(usageAfter.observedResponses - usageBefore.observedResponses).toBe(1);
    await recoveryEvidence("ECOSYSTEM", { family: "ECOSYSTEM", executionId: job.id, status: recovered.status,
      budgetBefore: blocked.modelRequestCount, budgetAfter: recovered.modelRequestCount, reused: "ecosystem-analyst",
      leaseReleased: !recovered.leaseToken, usage: { before: usageBefore, after: usageAfter } });
  });

  it("recupera el Impact Analyzer sin reemplazar entradas ni presupuesto", async () => {
    const detail = await fixture.detail();
    const target = detail.snapshot.nodes.find(({ name }) => name === "Servicio de datos")!;
    const queued = await fixture.mutate({ action: "analyze", data: { kind: "IMPACT", mode: "INTELLIGENT",
      consent: true, targets: [target.id], change: "Recuperación sintética", scope: "EXPANDED" } }) as { id: string };
    const blocked = await fixture.run(fakeEngine(async () => { throw Object.assign(new Error("fixture"), { status: 429 }); }));
    expect(blocked).toMatchObject({ id: queued.id, status: "BLOCKED", modelRequestCount: 1, activeSessionId: null });
    const usageBefore = await simulatedFamilyUsage(db, fixture.workspaceId, "IMPACT");
    expect(await claimNextWorkerAnalysis("impact-paused", db, fixture.machineId)).toBeNull();
    expect(await simulatedRecovery(db, fixture.machineId, model.id)).toBe(true);
    await fixture.mutate({ action: "resume", analysisId: queued.id });
    const recovered = await fixture.run(fakeEngine(async (sessionId) => ({ sessionId, model, text: JSON.stringify({
      assessments: detail.snapshot.nodes.filter(({ id }) => id !== target.id).map(({ id }) => ({
        nodeId: id, categories: ["UNKNOWN"], reason: "La evidencia estática no verifica el efecto.", evidenceIds: [],
      })), limitations: [],
    }) })));
    expect(recovered).toMatchObject({ id: queued.id, status: "COMPLETED", modelRequestCount: 2, leaseToken: null });
    expect(recovered.inputHash).toBe(blocked.inputHash);
    const usageAfter = await simulatedFamilyUsage(db, fixture.workspaceId, "IMPACT");
    expect(usageAfter.reserved - usageBefore.reserved).toBe(1);
    expect(usageAfter.recoveries - usageBefore.recoveries).toBe(1);
    expect(usageAfter.observedResponses - usageBefore.observedResponses).toBe(1);
    await recoveryEvidence("IMPACT", { family: "IMPACT", executionId: queued.id, status: recovered.status,
      budgetBefore: blocked.modelRequestCount, budgetAfter: recovered.modelRequestCount, reused: null,
      inputPreserved: recovered.inputHash === blocked.inputHash, leaseReleased: !recovered.leaseToken,
      usage: { before: usageBefore, after: usageAfter } });
  });

  it("confirma únicamente la interrupción de su sesión y no publica un resultado tardío", async () => {
    const queued = await fixture.mutate({ ...intelligent, data: { ...intelligent.data, change: "caso de cancelación" } }) as { id: string };
    let active = false;
    let interrupted: string | undefined;
    const engine = fakeEngine(async (sessionId) => {
      active = true;
      await fixture.mutate({ action: "cancel", analysisId: queued.id });
      return { sessionId, model, text: '{"proposals":[],"findings":[],"limitations":[]}' };
    }, async (sessionId) => {
      interrupted = sessionId;
      active = false;
      return { sessionId, interrupted: true };
    });
    engine.isActive = async () => active;
    const result = await fixture.run(engine);
    expect(result).toMatchObject({ status: "CANCELLED", activeSessionId: null, leaseToken: null, result: null });
    expect(result.events).toEqual(expect.arrayContaining([expect.objectContaining({ type: "engine.interruption_confirmed", sessionId: interrupted })]));
  });

  it("bloquea una publicación si el OWNER cambia el grafo durante la respuesta", async () => {
    const snapshot = await fixture.detail();
    await fixture.mutate({ ...intelligent, data: { ...intelligent.data, change: "edición concurrente" } });
    let prompts = 0;
    const result = await fixture.run(fakeEngine(async (sessionId) => {
      prompts++;
      await fixture.mutate({ action: "registerExternal", data: { name: "Otro sistema", category: "Personalizado" } });
      return { sessionId, text: '{"proposals":[],"findings":[],"limitations":[]}', model };
    }));
    expect(result).toMatchObject({ status: "BLOCKED", errorCode: "INPUT_CHANGED", result: null });
    expect(prompts).toBe(1);
    expect((await fixture.detail()).snapshot.edges).toEqual(snapshot.snapshot.edges);
  });

  it("actualiza evidencia de una detección pendiente, conserva historia y excluye sistemas archivados", async () => {
    const before = await fixture.detail();
    const related = before.snapshot.edges.find(({ source, evidence }) =>
      source === "DETECTED" && evidence.some(({ projectId }) => projectId === projects[0]!.project.id))!;
    const queued = await projects[0]!.enqueue(3);
    const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    expect(claim?.id).toBe(queued.id);
    await runClaimedAnalysis({ claim: claim!, machineId: fixture.machineId, database: db, workerId: fixture.workerId });
    expect((await fixture.detail()).snapshot.edges.find(({ id }) => id === related.id)?.outdated).toBe(true);
    await fixture.mutate(graphRequest);
    expect(await fixture.run()).toMatchObject({ status: "COMPLETED" });
    const after = await fixture.detail();
    const replaced = after.snapshot.edges.find(({ id }) => id === related.id)!;
    expect(replaced.outdated).toBe(false);
    expect(replaced.evidence.some(({ reportId }) => reportId === queued.id)).toBe(true);
    expect(after.revisions).toEqual(expect.arrayContaining([expect.objectContaining({ action: "REFRESH_DETECTION", dependencyId: related.id })]));
    const external = after.snapshot.nodes.find(({ kind }) => kind === "EXTERNAL")!;
    await fixture.mutate({ action: "archiveExternal", nodeId: external.id });
    expect((await fixture.detail()).snapshot.nodes.find(({ id }) => id === external.id)?.archived).toBe(true);
  });

  it("hace obsoleto un informe por nueva versión y bloquea cambios y revocaciones antes de publicar", async () => {
    const detail = await fixture.detail();
    const target = detail.snapshot.nodes.find(({ name }) => name === "Servicio de datos")!;
    await fixture.mutate({ action: "analyze", data: { kind: "IMPACT", mode: "INTELLIGENT", consent: true, targets: [target.id], scope: "EXPANDED" } });
    const engine = fakeEngine(async (sessionId) => {
      await db.projectAccessGrant.update({ where: { id: projects[1]!.grant.id }, data: { status: "REVOKED", revokedAt: new Date() } });
      return { sessionId, model, text: JSON.stringify({ assessments: detail.snapshot.nodes.filter(({ id }) => id !== target.id)
        .map(({ id }) => ({ nodeId: id, categories: ["UNKNOWN"], reason: "Insuficiente", evidenceIds: [] })), limitations: [] }) };
    });
    expect(await fixture.run(engine)).toMatchObject({ status: "BLOCKED", errorCode: "INPUT_CHANGED", result: null });
    const mobile = detail.snapshot.nodes.find(({ name }) => name === "Aplicación móvil")!;
    await fixture.mutate({ action: "removeProject", nodeId: mobile.id });
    expect((await fixture.detail()).history.some(({ outdated }) => outdated)).toBe(true);
    expect(await db.project.findUnique({ where: { id: mobile.projectId! } })).toMatchObject({ status: "ACTIVE" });
  });
});
