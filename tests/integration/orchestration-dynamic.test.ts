import { mkdir, writeFile } from "node:fs/promises";
import { config } from "dotenv";
import { afterAll, expect, it, vi } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { changeOrchestration, listOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { setupInferredPlan } from "../fixtures/orchestration-scope.ts";
import { setupFeedback } from "../fixtures/collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine } from "../fixtures/feedback-engine.ts";

config({ quiet: true });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
afterAll(() => db.$disconnect());
const artifact = async (name: string, data: unknown) => {
  if (process.env.MAP_EXPORT_DYNAMIC_EVIDENCE !== "1") return;
  await mkdir("artifacts", { recursive: true });
  await writeFile(`artifacts/phase-07-1-${name}.json`, `${JSON.stringify({ source: "POSTGRES_SIMULATED_ENGINE", data }, null, 2)}\n`);
};

it("infiere alcance, incorpora solo al aprobar y conserva presupuesto al pausar y reanudar", async () => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const run = await setupInferredPlan(db);
  const { fixture, taskId, command, identity, document } = run;
  try {
    expect(run.beforeApproval).toBe(0);
    expect(document.request.targetProjectId).toBeUndefined();
    expect(document.inferredScope).toMatchObject({ origin: fixture.projects[0]!.id });
    expect(document.proposedTeam).toHaveLength(4);
    expect((await command("approve", identity)).approvedAt).toEqual(run.approval.approvedAt);
    expect(await db.collaborationParticipant.count({ where: { taskId } })).toBe(4);
    expect(document.exclusions).toContain(run.independentId);
    expect(document.units[1]?.dependencies).toEqual([document.units[0]?.id]);
    expect(document.inferredScope).toMatchObject({ candidates: expect.arrayContaining([
      expect.objectContaining({ projectId: fixture.projects[2]!.id, classification: "CONTRACT_REVIEW", authorized: false }),
      expect.objectContaining({ projectId: run.independentId, classification: "NO_IDENTIFIED_IMPACT" }),
    ]) });
    await command("start", { ...identity, machineId: fixture.machineId, consent: true });
    const claim = () => claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    const primary = await claim();
    expect(primary).not.toBeNull();
    expect(await claim()).toBeNull();
    const { engine } = mockFeedbackEngine((prompt) => prompt.context.responsibilities === "VERIFY"
      ? fixtureReview(prompt, "APPROVED")
      : { content: "Resultado estático; la ejecución requiere validación adicional.", certainty: "OBSERVATION", evidenceId: prompt.evidence.id });
    const execute = (owned: NonNullable<typeof primary>) => runCollaboration({ claim: owned, machineId: fixture.machineId, database: db, engine });
    const read = async () => (await listOrchestration(fixture.ownerId, fixture.workspaceId, taskId, db))[0]!;
    await command("pause", identity);
    expect((await read()).executionState).toBe("PAUSE_REQUESTED");
    await execute(primary!);
    const paused = await read();
    expect(paused).toMatchObject({ executionState: "PAUSED", reserved: 2 });
    expect(await claim()).toBeNull();
    await command("resume", identity);
    const afterResume = await read();
    expect(afterResume.reserved).toBe(paused.reserved);
    const next = await claim();
    expect(next?.id).not.toBe(primary!.id);
    await execute(next!);
    const complete = await read();
    expect(complete).toMatchObject({ executionState: "COMPLETED", reserved: 4,
      synthesis: { outcome: "COMPLETED", criteriaPending: [] } });
    const dependent = await db.collaborationTurn.findFirstOrThrow({ where: { executionId: next!.id, kind: "WORK" } });
    const previous = complete.accepted.find(({ unitId }) => unitId === document.units[0]!.id);
    expect(JSON.stringify(dependent.context)).toContain(previous!.result);
    expect(JSON.stringify(dependent.context)).toContain(previous!.review);
    await artifact("scope-inference", { initial: run.initial.document, inferred: document.inferredScope, included: document.projects,
      excluded: document.exclusions, planId: run.plan.id });
    await artifact("dynamic-agent-selection", { before: run.beforeApproval, after: document.proposedTeam, digest: run.approval.digest });
    await artifact("pause-resume", { paused: paused.executionState, reservedBefore: paused.reserved,
      reservedAfter: afterResume.reserved, terminal: complete.executionState });
    await artifact("final-synthesis", complete.synthesis);
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 22000);

it.each([
  { kind: "DELEGATION_REQUEST", revokeBeforePublish: false },
  { kind: "QUESTION", revokeBeforePublish: false },
  { kind: "DELEGATION_REQUEST", revokeBeforePublish: true },
] as const)("coordina $kind (revocación antes de publicar: $revokeBeforePublish)", async ({ kind, revokeBeforePublish }) => {
  vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
  const fixture = await setupFeedback(db, 1, 1, { delegation: true });
  try {
    const task = await fixture.task("Coordinación de trabajo");
    const cmd = (action: string, body: object) =>
      changeOrchestration(fixture.ownerId, fixture.workspaceId, { action, taskId: task.id, ...body }, db);
    const root = task.participants.find(({ snapshot }) => (snapshot as { slug: string }).slug === "fixture-contract-author")!;
    const target = task.participants.find(({ snapshot }) => (snapshot as { slug: string }).slug === "fixture-extra-author-1")!;
    const proposal = await cmd("propose", { request: { description: "Coordinar un análisis estático.",
      strategy: kind === "QUESTION" ? "NETWORK" : "HIERARCHICAL", budget: 6 } });
    const base = planDocument.parse(proposal.document).units[0]!;
    const plan = await cmd("revise", { planId: proposal.id, digest: proposal.digest, units: [
      { ...base, id: "parent", participantId: root.id },
      { ...base, id: "child", participantId: target.id, dependencies: ["parent"],
        ...(kind === "QUESTION" ? { answerTo: "parent" } : { delegateFrom: "parent" }) },
      { ...base, id: "continuation", participantId: root.id, dependencies: ["child"] },
    ] });
    expect(plan.status).toBe("READY_FOR_APPROVAL");
    const identity = { planId: plan.id, digest: plan.digest };
    await cmd("approve", identity);
    await cmd("start", { ...identity, machineId: fixture.machineId, consent: true });
    const observed: { sessionInput: string; ids: string[] }[] = [];
    const { engine } = mockFeedbackEngine((prompt) => {
      if (prompt.context.responsibilities === "VERIFY") return fixtureReview(prompt, "APPROVED");
      observed.push({ sessionInput: prompt.inputId, ids: prompt.context.messages.map(({ id }) => id) });
      return { content: "Resultado del análisis estático autorizado.", certainty: "OBSERVATION", evidenceId: prompt.evidence.id,
        ...(observed.length === 1 ? { request: { unitId: "child", kind, content: "Contrasta el hallazgo con la evidencia fijada." } } : {}) };
    });
    if (revokeBeforePublish) {
      engine.observedRetries = async () => {
        await db.specialistDelegation.updateMany({ where: { workspaceId: fixture.workspaceId,
          fromId: root.assignmentId, toId: target.assignmentId }, data: { enabled: false } });
        return 0;
      };
      const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
      expect(claim).not.toBeNull();
      await runCollaboration({ claim: claim!, machineId: fixture.machineId, database: db, engine });
      const blocked = await db.collaborationExecution.findUniqueOrThrow({ where: { id: claim!.id } });
      expect(blocked).toMatchObject({ status: "BLOCKED", errorCode: "DELEGATION_REVOKED", activeSessionId: null });
      expect(await db.collaborationEntry.count({ where: { executionId: blocked.id } })).toBe(0);
      expect(await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId)).toBeNull();
      return;
    }
    for (const unit of ["parent", "child", "continuation"]) {
      const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
      if (!claim) {
        const jobs = await db.collaborationExecution.findMany({ where: { orchestrationPlanId: plan.id },
          select: { orchestrationUnitId: true, status: true, errorCode: true } });
        throw new Error(`Unidad ${unit} no disponible: ${JSON.stringify(jobs)}`);
      }
      const job = await db.collaborationExecution.findUniqueOrThrow({ where: { id: claim!.id } });
      expect(job.orchestrationUnitId).toBe(unit);
      expect(await claimNextWorkerAnalysis("other", db, fixture.machineId)).toBeNull();
      await runCollaboration({ claim: claim!, machineId: fixture.machineId, database: db, engine });
    }
    const [result] = await listOrchestration(fixture.ownerId, fixture.workspaceId, task.id, db);
    const request = await db.collaborationEntry.findFirstOrThrow({ where: { taskId: task.id, kind }, include: { recipients: true } });
    const acceptedChild = result!.accepted.find(({ unitId }) => unitId === "child")!;
    expect(request.recipients.map(({ participantId }) => participantId)).toEqual([target.id]);
    expect(observed[1]?.ids).toContain(request.id);
    expect(observed[2]?.ids).toContain(acceptedChild.result);
    const answer = await db.collaborationEntry.findFirst({ where: { taskId: task.id, kind: "ANSWER", replyToId: request.id },
      include: { recipients: true } });
    if (kind === "QUESTION") expect(answer?.recipients.map(({ participantId }) => participantId)).toEqual([root.id]);
    expect(result).toMatchObject({ executionState: "COMPLETED", reserved: 6 });
    await artifact(kind === "QUESTION" ? "network-requests" : "coordinated-delegation", {
      planId: plan.id, request, answer, child: acceptedChild, continuationContext: observed[2], result: result!.executionState,
    });
  } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
}, 26000);

it("revoca membresía, proyecto, participante, asignación, consentimiento, acceso, evidencia y permisos durante el turno", async () => {
  const cases = [];
  for (const name of ["membership", "project", "participant", "assignment", "consent", "share", "grant", "permissions"] as const) {
    vi.stubEnv("MAP_ORCHESTRATION_FIXTURES", "1");
    const run = await setupInferredPlan(db);
    const { fixture, identity, command, taskId, document } = run;
    try {
      await command("start", { ...identity, machineId: fixture.machineId, consent: true });
      const author = await db.collaborationParticipant.findUniqueOrThrow({ where: { id: document.units[0]!.participantId } });
      if (name === "membership") {
        const where = { workspaceId: fixture.workspaceId, userId: fixture.ownerId };
        await db.workspaceMembership.updateMany({ where, data: { status: "INACTIVE" } });
        expect(await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId)).toBeNull();
        await db.workspaceMembership.updateMany({ where, data: { status: "ACTIVE" } });
      }
      const root = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
      let target = root!;
      if (name === "share") {
        const rootEngine = mockFeedbackEngine((prompt) => prompt.context.responsibilities === "VERIFY" ? fixtureReview(prompt, "APPROVED")
          : { content: "Se conserva evidencia estática previa.", certainty: "OBSERVATION", evidenceId: prompt.evidence.id }).engine;
        await runCollaboration({ claim: target, engine: rootEngine, machineId: fixture.machineId, database: db });
        target = (await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId))!;
      }
      const entered = Promise.withResolvers<string>();
      const release = Promise.withResolvers<void>();
      const simulated = mockFeedbackEngine(async (prompt) => {
        entered.resolve(prompt.evidence.id);
        await release.promise;
        return { content: "Respuesta tardía que no debe persistirse.", certainty: "OBSERVATION", evidenceId: prompt.evidence.id };
      });
      const active = runCollaboration({ claim: target, engine: simulated.engine, machineId: fixture.machineId, database: db });
      try {
        await Promise.race([entered.promise, active.then(() => { throw new Error("NO_SIMULATED_PROMPT"); })]);
        switch (name) {
          case "membership": await db.workspaceMembership.updateMany({ where: { workspaceId: fixture.workspaceId, userId: fixture.ownerId }, data: { status: "INACTIVE" } }); break;
          case "project": await db.project.update({ where: { id: author.projectId }, data: { status: "ARCHIVED", archivedAt: new Date() } }); break;
          case "participant": await fixture.command({ action: "withdrawParticipant", taskId, participantId: author.id }); break;
          case "assignment": await db.specialistAssignment.update({ where: { id: author.assignmentId }, data: { enabled: false } }); break;
          case "consent": await fixture.command({ action: "revokeConsent", taskId, executionId: target.id }); break;
          case "share": await fixture.command({ action: "shareEvidence", taskId, participantId: document.units[1]!.participantId,
            evidenceId: fixture.evidence.id, revoke: true }); break;
          case "grant": await db.projectAccessGrant.update({ where: { id: fixture.grant.id }, data: { allowAiProcessing: false } }); break;
          case "permissions": await db.collaborationParticipant.update({ where: { id: author.id },
            data: { snapshot: { ...(author.snapshot as object), effectivePermissions: ["fixture-invalid-permission"] } } }); break;
        }
        await active;
      } finally { release.resolve(); await active; }
      const blocked = await db.collaborationExecution.findUniqueOrThrow({ where: { id: target.id } });
      const count = await db.collaborationEntry.count({ where: { taskId, executionId: target.id } });
      expect(blocked).toMatchObject({ status: "BLOCKED", activeSessionId: null, leaseToken: null });
      expect(count).toBe(0);
      expect(simulated.stopped).toHaveLength(1);
      expect(simulated.active.has("unrelated")).toBe(true);
      expect(await claimNextWorkerAnalysis("after-revocation", db, fixture.machineId)).toBeNull();
      cases.push({ name, id: blocked.id, status: blocked.status, reason: blocked.errorCode, published: count,
        beforeClaim: name === "membership" ? "NO_CLAIM" : null, unrelatedSessionPreserved: true });
    } finally { await fixture.cleanup(); vi.unstubAllEnvs(); }
  }
  await artifact("revocation-matrix", cases);
}, 90000);
