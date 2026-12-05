import type { getPrisma } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { analyzeGraph } from "@multi-agent-platform/ecosystem-analyzer";
import { setupFeedback } from "./collaboration-feedback.ts";
import { changeOrchestration } from "../../apps/web/lib/server/orchestration.ts";
import { planDocument } from "../../apps/web/lib/server/orchestration-plan.ts";

export async function setupInferredPlan(db: ReturnType<typeof getPrisma>, correctionBudget = 0) {
  const fixture = await setupFeedback(db, 3, 0, { teamPerProject: true });
  const independent = await fixture.addProject("eco-a-independent", "Planificador independiente");
  await fixture.mutate({ action: "registerExternal", data: { name: "Referencia externa", endpoint: "https://external.example.test", category: "Referencia" } });
  const ecosystemId = fixture.ecosystem.id;
  const { workspaceId } = fixture;
  const nodes = await db.ecosystemNode.findMany({ where: { workspaceId, ecosystemId } });
  const [producer, consumer, adapter] = fixture.projects.map(({ id }) => nodes.find(({ projectId }) => projectId === id)!);
  const edges = await db.ecosystemDependency.createManyAndReturn({ data: [
    { consumerId: consumer!.id, providerId: producer!.id, review: "CONFIRMED" as const },
    { consumerId: adapter!.id, providerId: consumer!.id, review: "CONFIRMED" as const },
    { consumerId: producer!.id, providerId: nodes.find(({ externalId }) => externalId)!.id, review: "PENDING" as const },
  ].map((edge) => ({ ...edge, workspaceId, ecosystemId, type: "DATA", source: "DECLARED",
    description: "Relación controlada del fixture.", evidence: [] })) });
  const graph = analyzeGraph(nodes.map(({ id }) => id), edges.filter(({ review }) => review === "CONFIRMED"));
  const current = await db.ecosystem.findUniqueOrThrow({ where: { id: ecosystemId } });
  const result = { outputGraphVersion: current.graphVersion, confirmedImpact: [graph.walk(producer!.id, "CONSUMERS")] };
  await db.ecosystemAnalysis.create({ data: { workspaceId, ecosystemId, requestedById: fixture.ownerId,
    kind: "IMPACT", mode: "LOCAL_INVENTORY", status: "COMPLETED", graphVersion: current.graphVersion,
    inputHash: digest(edges.map(({ id }) => id)), snapshot: {}, request: {}, result } });
  const objective = "Determinar el impacto de cambiar la representación de identificadores y preservar los códigos existentes.";
  const taskId = await fixture.draftTask("Transferencia inferida", objective);
  const command = (action: string, body: object) => changeOrchestration(fixture.ownerId, workspaceId, { action, taskId, ...body }, db);
  const producerProject = fixture.projects[0]!;
  const request = { description: `${objective} Proyecto objetivo: ${producerProject.name}.`, strategy: "HYBRID",
    budget: 4 + correctionBudget, correctionBudget };
  const initial = await command("propose", { request });
  await command("authorizeScope", { planId: initial.id, digest: initial.digest, projectId: fixture.projects[1]!.id });
  const plan = await command("propose", { request });
  const beforeApproval = await db.collaborationParticipant.count({ where: { taskId } });
  const identity = { planId: plan.id, digest: plan.digest };
  const approval = await command("approve", identity);
  const document = planDocument.parse(plan.document);
  for (const destination of document.units[1]?.reviewerId ? [document.units[1].participantId, document.units[1].reviewerId] : []) {
    await fixture.command({ action: "shareEvidence", taskId, participantId: destination, evidenceId: fixture.evidence.id });
  }
  return { fixture, taskId, command, initial, plan, approval, document, identity, beforeApproval, independentId: independent.project.id };
}
