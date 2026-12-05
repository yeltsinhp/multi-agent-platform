import { mkdir, writeFile } from "node:fs/promises";
import { config } from "dotenv";
import { afterAll, expect, it, vi } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { authorizeProviderRecovery, recordProviderPause } from "../../packages/database/src/provider-management.ts";
import { changeConnectionProfile, readProviderManager } from "../../apps/web/lib/server/provider-manager.ts";
import { changeOrchestration, listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine } from "../fixtures/feedback-engine.ts";

config({ quiet: true });
const url = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
const db = createPrismaClient(url);
const other = createPrismaClient(url);
afterAll(async () => { await db.$disconnect(); await other.$disconnect(); });

async function artifact(name: string, data: unknown) {
  if (process.env.MAP_EXPORT_PROVIDER_EVIDENCE !== "1") return;
  await mkdir("artifacts", { recursive: true });
  await writeFile(`artifacts/phase-08-${name}.json`, `${JSON.stringify({ source: "POSTGRES_WITHOUT_INFERENCE", data }, null, 2)}\n`);
}
const snapshot = { engine: "opencode", version: null, service: "AVAILABLE", catalog: "OBSERVED", authentication: "UNKNOWN",
  selection: "AVAILABLE", requested: "openai/fixture", resolved: { id: "fixture", providerID: "openai" }, defaultModel: null,
  providers: [{ id: "openai", activation: "enabled" }], models: [{ id: "fixture", providerID: "openai", enabled: true, deprecated: false }] };

it("administra etiquetas sin autenticar y proyecta un catálogo sanitizado por Workspace", async () => {
  const fixture = await setupFeedback(db);
  try {
    const { workspaceId, ownerId, memberId, machineId } = fixture;
    const fields = { name: "ChatGPT Plus", providerId: "openai", preferredModel: "openai/fixture" };
    const created = await changeConnectionProfile(ownerId, workspaceId, { action: "create", ...fields }, db);
    await changeConnectionProfile(ownerId, workspaceId, { action: "edit", id: created.id, ...fields, name: "ChatGPT Pro" }, db);
    await changeConnectionProfile(ownerId, workspaceId, { action: "select", id: created.id }, db);
    await expect(changeConnectionProfile(memberId, workspaceId, { action: "archive", id: created.id }, db)).rejects.toMatchObject({ status: 403 });
    await expect(changeConnectionProfile(ownerId, "otro-workspace", { action: "select", id: created.id }, db)).rejects.toMatchObject({ status: 404 });
    await expect(changeConnectionProfile(ownerId, workspaceId, { action: "create", ...fields, password: "fixture-secret" }, db)).rejects.toThrow();
    await expect(changeConnectionProfile(ownerId, workspaceId, { action: "resume", machineId }, db)).rejects.toThrow();
    await db.providerObservation.create({ data: { machineId, checkedAt: new Date(Date.now() - 120_000), snapshot: {
      ...snapshot, privatePayload: "fixture-secret",
    } } });
    const view = await readProviderManager(memberId, workspaceId, db);
    expect(view.profiles).toMatchObject([{ name: "ChatGPT Pro", selected: true, preferredModel: "openai/fixture" }]);
    expect(view.account).toEqual({ identity: "UNKNOWN", subscription: "UNKNOWN", quota: null, cost: null, tokens: null });
    expect(view.machines).toMatchObject([{ stale: true, observation: { catalog: "OBSERVED", authentication: "UNKNOWN" } }]);
    expect(JSON.stringify(view)).not.toContain("fixture-secret");
    await changeConnectionProfile(ownerId, workspaceId, { action: "archive", id: created.id }, db);
    expect((await readProviderManager(ownerId, workspaceId, db)).profiles).toEqual([]);
    await artifact("connection-profiles", { before: fields.name, after: view.profiles[0], archived: true, account: view.account });
    await artifact("model-catalog", { machines: view.machines });
    await artifact("security-validation", { memberMutationRejected: true, crossWorkspaceRejected: true, secretInputRejected: true,
      secretProjectionExcluded: true, globalCommandRejected: true });
  } finally {
    await db.connectionProfile.deleteMany({ where: { workspaceId: fixture.workspaceId } });
    await fixture.cleanup();
  }
}, 16000);

it("dos Workers respetan la pausa persistida y el tercero conserva los resultados aceptados", async () => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db);
  try {
    const { workspaceId, ownerId, machineId } = fixture;
    const task = await fixture.task("Recuperación del proveedor");
    const cmd = (action: string, data: object) => changeOrchestration(ownerId, workspaceId, { action, taskId: task.id, ...data }, db);
    const draft = await cmd("propose", { request: { strategy: "SEQUENTIAL", budget: 6, description: "Comparar la evidencia estática." } });
    const base = planDocument.parse(draft.document).units[0]!;
    const plan = await cmd("revise", { planId: draft.id, digest: draft.digest, units: [base,
      { ...base, id: "second", dependencies: [base.id] }, { ...base, id: "third", dependencies: ["second"] }] });
    const identity = { planId: plan.id, digest: plan.digest };
    await cmd("approve", identity);
    await cmd("start", { ...identity, machineId, consent: true });
    let prompts = 0;
    const { engine } = mockFeedbackEngine((prompt) => {
      prompts++;
      return prompt.context.responsibilities === "VERIFY" ? fixtureReview(prompt, "APPROVED")
        : { content: "El contrato estático requiere texto.", evidenceId: prompt.evidence.id, certainty: "OBSERVATION" };
    });
    const run = async () => {
      const claim = await claimNextWorkerAnalysis("phase-08-fixture", db, machineId);
      expect(claim).not.toBeNull();
      await runCollaboration({ claim: claim!, database: db, machineId, engine });
    };
    await run();
    await run();
    const prior = (await listOrchestration(ownerId, workspaceId, task.id, db))[0]!;
    expect(prior.accepted).toHaveLength(2);
    await recordProviderPause(db, machineId, prior.executions[0]!.id, "TEST_SIMULATION",
      { status: 429, retryAfterMs: 60_000, message: "fixture-secret" }, async () => true);
    await recordProviderPause(other, machineId, prior.executions[0]!.id, "TEST_SIMULATION", { status: 429 }, async () => true);
    const claims = await Promise.all([claimNextWorkerAnalysis("A", db, machineId), claimNextWorkerAnalysis("B", other, machineId)]);
    expect(claims).toEqual([null, null]);
    const paused = await readProviderManager(ownerId, workspaceId, db);
    expect(paused.metrics.budgetReserved).toBe(4);
    expect(paused.machines).toMatchObject([{ providerPauseCode: "OPENCODE_RATE_LIMIT" }]);
    await expect(authorizeProviderRecovery(db, machineId)).rejects.toThrow("RETRY_AFTER_PENDING");
    await db.localMachine.update({ where: { id: machineId }, data: { providerRetryNotBefore: new Date(0) } });
    await expect(authorizeProviderRecovery(db, machineId)).rejects.toThrow("DIAGNOSTIC_REQUIRED");
    await db.providerObservation.create({ data: { machineId, checkedAt: new Date(), snapshot } });
    expect(await authorizeProviderRecovery(db, machineId)).toBe(true);
    expect(await authorizeProviderRecovery(other, machineId)).toBe(false);
    await run();
    const complete = (await listOrchestration(ownerId, workspaceId, task.id, db))[0]!;
    expect(complete).toMatchObject({ executionState: "COMPLETED", reserved: 6 });
    expect(complete.accepted).toEqual(expect.arrayContaining(prior.accepted));
    expect(prompts).toBe(6);
    const events = await db.providerEvent.findMany({ where: { machineId }, orderBy: { createdAt: "asc" } });
    expect(events.map(({ kind }) => kind)).toEqual(["PAUSED", "RECOVERY_AUTHORIZED"]);
    expect(JSON.stringify(events)).not.toContain("fixture-secret");
    await artifact("provider-error-handling", { events, rejectedEarly: true, rejectedWithoutDiagnostic: true });
    await artifact("pause-recovery", { planId: plan.id, before: prior.accepted, after: complete.accepted,
      status: complete.executionState, claimsWhilePaused: claims, beforeBudget: prior.reserved, afterBudget: complete.reserved });
    await artifact("usage-observability", { observedByMock: prompts, metrics: (await readProviderManager(ownerId, workspaceId, db)).metrics });
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 27000);
