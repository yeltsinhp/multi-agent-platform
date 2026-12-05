import type { getPrisma } from "@multi-agent-platform/database";
import { claimNextWorkerAnalysis } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";
import { setupFeedback } from "./collaboration-feedback.ts";
import { fixtureReview, mockFeedbackEngine } from "./feedback-engine.ts";
import { changeOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";
import { simulatedRecovery } from "./provider-recovery.ts";

export async function prepareFeedbackViews(db: ReturnType<typeof getPrisma>, ownerId: string, memberId: string) {
  const fixture = await setupFeedback(db, 2, 0, { teamPerProject: true });
  try {
    await db.workspaceMembership.createMany({ data: [
      { workspaceId: fixture.workspaceId, userId: ownerId, role: "OWNER" },
      { workspaceId: fixture.workspaceId, userId: memberId, role: "MEMBER" },
    ] });
    const task = await fixture.task("Vista de colaboración sintética");
    await task.share(task.verifierId, fixture.evidence.id);
    await task.share(task.responsibleId, fixture.extraEvidence[0]!.id);
    const original = await task.publish("original", "La ejecución confirmó que puede cambiar el tipo del campo.");
    const alternatives = await Promise.all([
      task.publish("text", "Preservar el tipo cadena.", "PROPOSAL", "string"),
      task.publish("number", "Exigir el tipo entero.", "PROPOSAL", "integer"),
    ]);
    await fixture.command({ action: "registerConflict", taskId: task.id, scopeKey: "catalog-code.wire-type",
      leftId: alternatives[0]!.id, rightId: alternatives[1]!.id, description: "Ambas alternativas exigen tipos distintos para un solo campo." });
    const conflict = await db.collaborationConflict.findFirstOrThrow({ where: { taskId: task.id } });
    const { engine } = mockFeedbackEngine((prompt) => {
      if (prompt.publications) return { publicationIds: prompt.publications, evidenceId: prompt.evidence.id,
        candidateId: alternatives[0]!.id, reason: "El campo exige una cadena y no permite aplicar ambos tipos.",
        alternatives: ["Cadena conserva los códigos.", "Entero descarta los ceros iniciales."], constraintsSatisfied: true };
      if (prompt.context.responsibilities === "CORRECT") return { originalId: original.id, feedbackId: prompt.inputId,
        evidenceId: prompt.evidence.id, changes: "Atribuir la afirmación al contrato estático.",
        content: "Solo hay evidencia declarativa de que el campo es una cadena." };
      return fixtureReview(prompt, prompt.round === 0 ? "CHANGES_REQUESTED" : "APPROVED");
    });
    const run = async (id: string) => {
      const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
      if (claim?.id !== id) throw new Error("FIXTURE_CLAIM_FAILED");
      await runCollaboration({ claim, machineId: fixture.machineId, database: db, engine });
    };
    await run((await task.startMulti(original.id)).id);
    await run((await task.start("CONFLICT_REVIEW", conflict.id, 1)).id);
    const beforeRevoke = await task.publish("revoke", "Otra observación controlada para la interfaz.");
    const blocked = await task.start("SEMANTIC_REVIEW", beforeRevoke.id, 1);
    await fixture.command({ action: "revokeConsent", taskId: task.id, executionId: blocked.id });
    await run(blocked.id);
    const completion = await fixture.task("Criterios y pausa");
    const command = (action: string, data: object) => changeOrchestration(ownerId, fixture.workspaceId, {
      action, taskId: completion.id, ...data,
    }, db);
    const runtime = "Demostrar compatibilidad en ejecución.";
    const proposal = await command("propose", { request: { description: "Comparar contratos.", strategy: "SEQUENTIAL", budget: 4,
      criterionRequirements: [{ description: runtime, required: true, evidenceType: "RUNTIME" }] } });
    const units = planDocument.parse(proposal.document).units.map((unit, position) => position === 0 ? unit
      : { ...unit, criteria: unit.criteria.filter((criterion) => criterion !== runtime) });
    const plan = await command("revise", { planId: proposal.id, digest: proposal.digest, units });
    const identity = { planId: plan.id, digest: plan.digest };
    await command("approve", identity);
    const previous = process.env.MAP_ORCHESTRATION_FIXTURES;
    process.env.MAP_ORCHESTRATION_FIXTURES = "1";
    try { await command("start", { ...identity, machineId: fixture.machineId, consent: true }); }
    finally {
      if (previous === undefined) delete process.env.MAP_ORCHESTRATION_FIXTURES;
      else process.env.MAP_ORCHESTRATION_FIXTURES = previous;
    }
    const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    if (!claim) throw new Error("FIXTURE_CLAIM_FAILED");
    await command("pause", identity);
    const completionEngine = mockFeedbackEngine((prompt) => prompt.context.responsibilities === "VERIFY"
      ? fixtureReview(prompt, "APPROVED")
      : { content: "Observación declarativa basada en evidencia estática.", evidenceId: prompt.evidence.id, certainty: "OBSERVATION" }).engine;
    await runCollaboration({ claim, machineId: fixture.machineId, database: db, engine: completionEngine });
    const recoveryTask = await fixture.task("Colaboración pendiente de recuperación");
    await recoveryTask.share(recoveryTask.verifierId, fixture.evidence.id);
    await recoveryTask.share(recoveryTask.responsibleId, fixture.extraEvidence[0]!.id);
    const recoveryOriginal = await recoveryTask.publish("recovery", "Contrato estático pendiente de revisión.");
    const recovery = await recoveryTask.startMulti(recoveryOriginal.id);
    const recoveryClaim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    if (recoveryClaim?.id !== recovery.id) throw new Error("FIXTURE_CLAIM_FAILED");
    const recoveryEngine = mockFeedbackEngine(() => { throw Object.assign(new Error("fixture"), { status: 429 }); }).engine;
    const resolve = recoveryEngine.resolveModel!;
    recoveryEngine.resolveModel = async (...args) => ({ ...await resolve(...args), model: { id: "fixture-recovery", providerID: "openai" } });
    await runCollaboration({ claim: recoveryClaim, machineId: fixture.machineId, database: db, engine: recoveryEngine });
    if (!await simulatedRecovery(db, fixture.machineId, "fixture-recovery")) throw new Error("FIXTURE_RECOVERY_FAILED");
    return { taskId: task.id, completionTaskId: completion.id, recoveryId: recovery.id, workspaceId: fixture.workspaceId, cleanup: async () => {
      await db.connectionProfile.deleteMany({ where: { workspaceId: fixture.workspaceId } });
      await fixture.cleanup();
    } };
  } catch (error) {
    await fixture.cleanup();
    throw error;
  }
}
