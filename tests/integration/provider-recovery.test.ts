import { config } from "dotenv";
import { afterAll, expect, it, vi } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { changeOrchestration, listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";
import { readProviderManager } from "../../apps/web/lib/server/provider-manager.ts";
import { recoverCollaboration } from "../../apps/web/lib/server/provider-recovery.ts";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine, type FeedbackPrompt } from "../fixtures/feedback-engine.ts";
import { recoveryEvidence, recoveryObservation, simulatedRecovery } from "../fixtures/provider-recovery.ts";

config({ quiet: true });
const url = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
const db = createPrismaClient(url);
const concurrent = createPrismaClient(url);
afterAll(async () => { await db.$disconnect(); await concurrent.$disconnect(); });

it.each(["COLLABORATION", "ORCHESTRATION"] as const)("recupera %s conservando publicaciones y reservas", async (family) => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db);
  try {
    const { ownerId, workspaceId, machineId } = fixture;
    const task = await fixture.task("Recuperación individual");
    let planId: string | null = null;
    const orchestration = family === "ORCHESTRATION";
    if (orchestration) {
      const command = (action: string, data: object) => changeOrchestration(ownerId, workspaceId,
        { action, taskId: task.id, ...data }, db);
      const draft = await command("propose", { request: { strategy: "SEQUENTIAL", budget: 5, description: "Evaluar contrato." } });
      const unit = planDocument.parse(draft.document).units[0]!;
      const plan = await command("revise", { planId: draft.id, digest: draft.digest, units: [{ ...unit, promptLimit: 3 },
        { ...unit, id: "second", dependencies: [unit.id] }] });
      planId = plan.id;
      const identity = { planId, digest: plan.digest };
      await command("approve", identity);
      await command("start", { ...identity, machineId, consent: true });
    } else {
      const original = await task.publish("original", "El contrato exige conservar los identificadores de texto.");
      await task.start("SEMANTIC_REVIEW", original.id, 4);
    }
    const model = { providerID: "openai", id: "fixture-recovery" };
    const calls: string[] = [];
    let originalId: string | null = null;
    let fail = true;
    const answer = (prompt: FeedbackPrompt) => {
      const turn = prompt.context.responsibilities;
      calls.push(turn);
      if (turn === "VERIFY") {
        if (orchestration && fail) throw Object.assign(new Error("fixture"), { status: 401 });
        originalId ??= prompt.inputId;
        return fixtureReview(prompt, orchestration || prompt.round > 0 ? "APPROVED" : "CHANGES_REQUESTED");
      }
      if (turn === "CORRECT") {
        if (fail) throw Object.assign(new Error("fixture"), { status: 429 });
        return { originalId, feedbackId: prompt.inputId, evidenceId: prompt.evidence.id,
          content: "El contrato estático exige conservar los identificadores.", changes: "Se explicitó el origen declarativo." };
      }
      return { content: "La evidencia estática exige texto.", evidenceId: prompt.evidence.id, certainty: "OBSERVATION" };
    };
    const simulated = mockFeedbackEngine(answer);
    const resolve = simulated.engine.resolveModel!;
    simulated.engine.resolveModel = async (...args) => ({ ...await resolve(...args), model });
    const prompt = simulated.engine.prompt;
    simulated.engine.prompt = async (...args) => ({ ...await prompt(...args), model });
    const run = async () => {
      const claim = await claimNextWorkerAnalysis("recovery-fixture", db, machineId);
      expect(claim).not.toBeNull();
      await runCollaboration({ claim: claim!, machineId, database: db, engine: simulated.engine });
      return claim!.id;
    };
    const executionId = await run();
    const state = () => db.collaborationExecution.findUniqueOrThrow({ where: { id: executionId }, include: { turns: true } });
    const blocked = await state();
    expect(blocked).toMatchObject({ status: "BLOCKED", modelRequestCount: 2, activeSessionId: null, leaseToken: null,
      errorCode: orchestration ? "PROVIDER_401" : "PROVIDER_429" });
    const first = blocked.turns.find(({ status }) => status === "COMPLETED")!;
    expect(first.resultId).toBeTruthy();
    expect(await claimNextWorkerAnalysis("paused", concurrent, machineId)).toBeNull();
    await expect(recoverCollaboration(ownerId, workspaceId, executionId, db)).rejects.toThrow("PROVIDER_PAUSED");
    expect(await simulatedRecovery(db, machineId, "another-model")).toBe(true);
    if (orchestration) {
      const { modelImpact } = await readProviderManager(ownerId, workspaceId, db);
      expect(modelImpact.flatMap(({ plans }) => plans)).toEqual(expect.arrayContaining([
        expect.objectContaining({ executionId, planId, model: "openai/fixture-recovery", source: "TURN_SNAPSHOT" }),
      ]));
    }
    await expect(recoverCollaboration(ownerId, workspaceId, executionId, db)).rejects.toThrow("MODEL_UNAVAILABLE");
    await db.providerObservation.update({ where: { machineId }, data: { snapshot: recoveryObservation(model.id) } });
    await expect(recoverCollaboration(fixture.memberId, workspaceId, executionId, db)).rejects.toMatchObject({ status: 403 });
    await expect(recoverCollaboration(ownerId, "unrelated", executionId, db)).rejects.toMatchObject({ status: 404 });
    await db.projectAccessGrant.update({ where: { id: fixture.grant.id }, data: { allowAiProcessing: false } });
    await expect(recoverCollaboration(ownerId, workspaceId, executionId, db)).rejects.toThrow("EVIDENCE_NOT_AUTHORIZED");
    await db.projectAccessGrant.update({ where: { id: fixture.grant.id }, data: { allowAiProcessing: true } });
    const verifier = task.participants.find(({ id }) => id === task.verifierId)!;
    const reversible = [
      { set: (on: boolean) => db.workspaceMembership.update({ where: { workspaceId_userId: { workspaceId, userId: ownerId } },
        data: { status: on ? "INACTIVE" : "ACTIVE" } }), reason: "inactiva" },
      { set: (on: boolean) => db.project.update({ where: { id: verifier.projectId },
        data: { status: on ? "ARCHIVED" : "ACTIVE", archivedAt: on ? new Date() : null } }),
        reason: "PARTICIPANT_REVOKED" },
      { set: (on: boolean) => db.collaborationParticipant.update({ where: { id: verifier.id }, data: { withdrawnAt: on ? new Date() : null } }),
        reason: "PARTICIPANT_REVOKED" },
      { set: (on: boolean) => db.specialistAssignment.update({ where: { id: verifier.assignmentId }, data: { enabled: !on } }),
        reason: "PARTICIPANT_REVOKED" },
      { set: (on: boolean) => db.collaborationExecution.update({ where: { id: executionId }, data: { consentRevokedAt: on ? new Date() : null } }),
        reason: "AUTHORIZATION_REVOKED" },
      { set: (on: boolean) => db.collaborationParticipant.update({ where: { id: verifier.id }, data: {
        snapshot: { ...(verifier.snapshot as Record<string, never>), effectivePermissions: on ? ["SIMULATED_RESTRICTION"] : [] },
      } }), reason: "PIN_REVOKED" },
      { set: (on: boolean) => db.collaborationExecution.update({ where: { id: executionId },
        data: { activeSessionId: on ? "pending-fixture-owned-session" : null } }), reason: "SESSION_RECONCILIATION_REQUIRED" },
    ];
    for (const check of reversible) {
      await check.set(true);
      try { await expect(recoverCollaboration(ownerId, workspaceId, executionId, db)).rejects.toThrow(check.reason); }
      finally { await check.set(false); }
    }
    const votes = await Promise.all([recoverCollaboration(ownerId, workspaceId, executionId, db),
      recoverCollaboration(ownerId, workspaceId, executionId, concurrent)]);
    expect(votes).toEqual([{ id: executionId, status: "PENDING" }, { id: executionId, status: "PENDING" }]);
    expect(await db.providerEvent.count({ where: { executionId, kind: "WORK_RECOVERY_AUTHORIZED" } })).toBe(1);
    expect((await state()).modelRequestCount).toBe(2);
    fail = false;
    expect(await run()).toBe(executionId);
    if (orchestration) {
      await run();
      expect((await listOrchestration(ownerId, workspaceId, task.id, db))[0]).toMatchObject({ executionState: "COMPLETED", reserved: 5 });
    }
    const done = await state();
    expect(done).toMatchObject({ status: "COMPLETED", modelRequestCount: orchestration ? 3 : 4, activeSessionId: null, leaseToken: null });
    expect(done.turns.find(({ id }) => id === first.id)?.resultId).toBe(first.resultId);
    expect(calls).toEqual(orchestration ? ["WORK", "VERIFY", "VERIFY", "WORK", "VERIFY"] : ["VERIFY", "CORRECT", "CORRECT", "VERIFY"]);
    const { usage } = await readProviderManager(ownerId, workspaceId, db);
    const familyUsage = usage.families.find((row) => row.family === family);
    expect(familyUsage).toMatchObject({ reserved: calls.length, recoveries: 1, actualAttempts: null,
      observedResponses: calls.length - 1, acceptedNativeCorrections: orchestration ? 0 : 1 });
    expect(usage.turnGroups.some(({ provider, provenance }) => provider === "openai" && provenance === "EFFECTIVE")).toBe(true);
    await recoveryEvidence(family, { family, planId, executionId, calls, budgetBefore: blocked.modelRequestCount,
      budgetAfter: done.modelRequestCount, reused: first.resultId, status: done.status, leaseReleased: !done.leaseToken,
      reconciled: done.activeSessionId === null, authorizations: 1, modelUnavailableRejected: true, revokedGrantRejected: true,
      preconditionRejections: reversible.map(({ reason }) => reason), usage: { after: familyUsage } });
    if (orchestration) await recoveryEvidence("usage", usage);
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 27000);

it("describe modelos explícitos y heredados ausentes solo con catálogo válido y reciente", async () => {
  const fixture = await setupFeedback(db, 1, 0, { explicitModel: "openai/fixture-explicit-missing" });
  try {
    const { workspaceId, ownerId, machineId } = fixture;
    const task = await fixture.task("Impacto de catálogo");
    const plan = await changeOrchestration(ownerId, workspaceId, { taskId: task.id, action: "propose",
      request: { strategy: "SEQUENTIAL", budget: 2, description: "Evaluar evidencia." } }, db);
    const snapshot = { ...recoveryObservation("fixture-present"), requested: "openai/fixture-inherited-missing" };
    await db.providerObservation.create({ data: { machineId, checkedAt: new Date(), snapshot } });
    const read = async (days = 30) => (await readProviderManager(ownerId, workspaceId, db, days));
    const missing = (await read()).modelImpact.find((row) => row.machineId === machineId)!;
    expect(missing.agents).toEqual(expect.arrayContaining([
      expect.objectContaining({ model: "openai/fixture-explicit-missing", source: "AGENT_VERSION" }),
      expect.objectContaining({ model: "openai/fixture-inherited-missing", source: "WORKER_INHERITED" }),
    ]));
    expect(missing.plans.filter(({ planId }) => planId === plan.id)).toHaveLength(2);
    await db.providerObservation.update({ where: { machineId }, data: { checkedAt: new Date(Date.now() - 120_000) } });
    const stale = (await read()).modelImpact[0]!;
    expect(stale).toMatchObject({ catalogState: "STALE", agents: [], plans: [] });
    for (const invalid of [{ ...snapshot, models: [] }, { ...snapshot, service: "UNREACHABLE" }]) {
      await db.providerObservation.update({ where: { machineId }, data: { checkedAt: new Date(), snapshot: invalid } });
      expect((await read()).modelImpact[0]).toMatchObject({ catalogState: "UNKNOWN", agents: [], plans: [] });
    }
    await db.projectAnalysis.updateMany({ where: { workspaceId }, data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });
    expect((await read(7)).usage.families.find(({ family }) => family === "PROJECT")?.jobs).toBe(0);
    expect((await read(30)).usage.families.find(({ family }) => family === "PROJECT")?.jobs).toBeGreaterThan(0);
    await recoveryEvidence("model-impact", { missing, stale, invalidCatalogIsUnknown: true });
  } finally { await fixture.cleanup(); }
}, 17000);
