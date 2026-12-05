import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { z } from "zod";
import { key } from "./collaboration-protocol.ts";

export const criterionRequirement = z.object({
  description: z.string().trim().min(1).max(400),
  required: z.boolean(),
  evidenceType: z.enum(["STATIC", "PROPOSAL", "SIMULATED", "AUTOMATED_TEST", "RUNTIME", "HUMAN_CONFIRMATION"]),
}).strict();

export const criterionDefinition = criterionRequirement.extend({ id: key });
export type Criterion = z.infer<typeof criterionDefinition>;

const evaluation = z.object({
  criterionId: key,
  status: z.enum(["SATISFIED", "NOT_SATISFIED", "INSUFFICIENT_EVIDENCE", "BLOCKED", "NOT_APPLICABLE"]),
  evidenceIds: z.array(key).max(8),
  reason: z.string().trim().min(8).max(300),
  limitation: z.string().trim().min(1).max(300).optional(),
  missing: z.string().trim().min(1).max(300).optional(),
}).strict();

export const criterionEvaluations = z.array(evaluation).max(12);
export type Assessment = z.infer<typeof evaluation>;

export function defineCriteria(taskId: string, mandatory: readonly string[],
  requirements: readonly z.infer<typeof criterionRequirement>[]) {
  const requested = new Map(requirements.map((criterion) => [criterion.description, criterion]));
  return [...new Set([...mandatory, ...requested.keys()])].map((description): Criterion => ({
    id: `criterion-${digest([taskId, description]).slice(0, 24)}`,
    description,
    required: mandatory.includes(description) || (requested.get(description)?.required ?? true),
    evidenceType: requested.get(description)?.evidenceType ?? "STATIC",
  }));
}

export function validateAssessments(criteria: readonly Criterion[], evaluations: readonly Assessment[],
  evidenceIds: readonly string[], publication: { kind: string; payload: unknown }) {
  const byId = new Map(criteria.map((criterion) => [criterion.id, criterion]));
  const proposals = z.object({ certainty: z.literal("PROPOSAL") }).safeParse(publication.payload).success;
  if (new Set(evaluations.map(({ criterionId }) => criterionId)).size !== evaluations.length
    || evaluations.some(({ criterionId, evidenceIds: ids }) => !byId.has(criterionId)
      || new Set(ids).size !== ids.length || ids.some((id) => !evidenceIds.includes(id)))) {
    throw new Error("CRITERION_REFERENCE_INVALID");
  }
  return evaluations.map((item): Assessment => {
    const requirement = byId.get(item.criterionId)!;
    const sufficient = item.evidenceIds.length > 0 && (requirement.evidenceType === "STATIC"
      || (requirement.evidenceType === "PROPOSAL" && (proposals || publication.kind === "PROPOSAL")));
    // Los extractos del analizador son estáticos. El texto del revisor no
    // convierte una observación estática en evidencia de ejecución o humana.
    if (item.status === "SATISFIED" && !sufficient) return { ...item, status: "INSUFFICIENT_EVIDENCE",
      missing: `Falta evidencia autorizada del tipo ${requirement.evidenceType}.` };
    return item;
  });
}
