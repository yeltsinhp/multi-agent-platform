import { z } from "zod";
import { evidencePin } from "./collaboration-evidence.ts";
import { key } from "./collaboration-protocol.ts";
import { criterionDefinition, criterionRequirement } from "./orchestration-criteria.ts";

export const strategies = ["SEQUENTIAL", "PARALLEL", "HIERARCHICAL", "NETWORK", "HYBRID"] as const;
const text = z.string().trim().min(1).max(400);
export const planningRequest = z.object({
  description: text, strategy: z.enum(strategies), priority: z.number().int().min(0).max(9).default(0),
  budget: z.number().int().min(2).max(12),
  targetProjectId: key.optional(),
  correctionBudget: z.number().int().min(0).max(4).optional(),
  criterionRequirements: z.array(criterionRequirement).max(12).optional(),
}).strict();
const unit = z.object({
  id: key, projectId: key, participantId: key, reviewerId: key.nullable(),
  objective: text, kind: key, dependencies: z.array(key).max(12), decisionKeys: z.array(key).max(8),
  delegateFrom: key.nullable(), evidence: z.array(evidencePin).min(1).max(8),
  answerTo: key.optional(),
  promptLimit: z.number().int().min(1).max(6), criteria: z.array(text).min(1).max(12),
}).strict();
export const planDocument = z.object({
  request: planningRequest, objective: text, constraints: z.array(text).max(12),
  classification: z.array(key).min(1).max(8), projects: z.array(key).min(1).max(12),
  exclusions: z.array(key).max(200), uncertainties: z.array(text).max(40),
  pins: z.array(z.object({ id: key, snapshotDigest: key })).max(12),
  inferredScope: z.json().optional(),
  acceptance: z.array(criterionDefinition).min(1).max(12).optional(),
  proposedTeam: z.array(z.object({ id: key, assignmentId: key, projectId: key, manifestId: key, role: key,
    snapshot: z.json(), reason: text })).max(12).optional(),
  units: z.array(unit).max(12),
}).strict();
export type PlanDocument = z.output<typeof planDocument>;
export type WorkUnit = PlanDocument["units"][number];

export function validatePlan(plan: PlanDocument, participants: readonly {
  id: string; projectId: string; role: string; assignmentId: string; delegations: readonly { fromId: string; toId: string }[];
}[]) {
  const errors = new Set<string>();
  const units = new Map(plan.units.map((item) => [item.id, item]));
  const actors = new Map(participants.map((item) => [item.id, item]));
  if (!units.size) errors.add("NO_WORK");
  if (plan.acceptance) {
    if (plan.acceptance.some(({ description }) => !plan.units.some((item) => item.criteria.includes(description)))
      || plan.units.some((item) => item.criteria.some((description) => !plan.acceptance!.some((criterion) => criterion.description === description))))
      errors.add("CRITERION_ASSIGNMENT_INVALID");
    if (plan.units.some((item) => !item.reviewerId)) errors.add("INDEPENDENT_REVIEW_REQUIRED");
  }
  if (units.size !== plan.units.length || new Set(plan.projects).size !== plan.projects.length) errors.add("DUPLICATE_ID");
  if (plan.units.reduce((total, item) => total + item.promptLimit, 0) > plan.request.budget) errors.add("PROMPT_BUDGET");
  const visited = new Set<string>();
  const path = new Set<string>();
  function visit(id: string) {
    if (path.has(id)) { errors.add("EXECUTION_CYCLE"); return; }
    if (visited.has(id)) return;
    const item = units.get(id);
    if (!item) { errors.add("UNKNOWN_DEPENDENCY"); return; }
    path.add(id);
    item.dependencies.forEach(visit);
    path.delete(id);
    visited.add(id);
  }
  for (const item of plan.units) {
    const author = actors.get(item.participantId);
    const reviewer = item.reviewerId ? actors.get(item.reviewerId) : null;
    if (!author || author.projectId !== item.projectId || !plan.projects.includes(item.projectId)) errors.add("UNAUTHORIZED_PARTICIPANT");
    if (item.reviewerId && (!reviewer || reviewer.role !== "VERIFIER" || reviewer.id === author?.id
      || reviewer.projectId !== item.projectId || item.promptLimit < 2)) errors.add("INDEPENDENT_REVIEW_REQUIRED");
    if (new Set(item.dependencies).size !== item.dependencies.length || new Set(item.evidence.map(({ id }) => id)).size !== item.evidence.length)
      errors.add("DUPLICATE_REFERENCE");
    visit(item.id);
    if (item.delegateFrom) {
      const parent = units.get(item.delegateFrom);
      const from = parent && actors.get(parent.participantId);
      if (!from || !author || from.projectId !== author.projectId || !item.dependencies.includes(parent.id)
        || !from.delegations.some((edge) => edge.fromId === from.assignmentId && edge.toId === author.assignmentId))
        errors.add("DELEGATION_NOT_AUTHORIZED");
      const ancestor = parent?.delegateFrom && units.get(parent.delegateFrom);
      if (ancestor && ancestor.delegateFrom) errors.add("DELEGATION_DEPTH");
      if (!["HYBRID", "HIERARCHICAL"].includes(plan.request.strategy)) errors.add("DELEGATION_PATTERN");
    }
    if (item.answerTo && (!["NETWORK", "HYBRID"].includes(plan.request.strategy) || !item.dependencies.includes(item.answerTo)
      || units.get(item.answerTo)?.participantId === item.participantId || item.delegateFrom)) errors.add("NETWORK_REQUEST_INVALID");
    if (plan.units.filter((target) => target.answerTo === item.id || target.delegateFrom === item.id).length > 1)
      errors.add("REQUEST_LIMIT");
  }
  if (plan.request.strategy === "SEQUENTIAL" && plan.units.some((item, index) =>
    index > 0 && !item.dependencies.includes(plan.units[index - 1]!.id))) errors.add("SEQUENTIAL_ORDER");
  if (plan.request.strategy === "HIERARCHICAL" && !plan.units.some(({ delegateFrom }) => delegateFrom)) errors.add("DELEGATION_REQUIRED");
  return [...errors];
}

export function scheduleUnits(units: readonly WorkUnit[], statuses: ReadonlyMap<string, string>, conflicts: ReadonlySet<string>) {
  return units.filter((item) => statuses.get(item.id) === "PENDING"
    && item.dependencies.every((id) => statuses.get(id) === "COMPLETED")
    && item.decisionKeys.every((key) => !conflicts.has(key)));
}
