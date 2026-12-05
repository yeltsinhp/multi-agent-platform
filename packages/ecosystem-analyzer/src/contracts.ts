import { z } from "zod";
import { graphLimits } from "./graph.ts";

export const identifier = z.string().min(1).max(150);
export const classification = z.string().trim().min(1).max(60)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u);
const token = z.string().regex(/^[\w./:@{}-]{1,150}$/u);
const route = z.string().regex(/^\/[\w/{}.-]{0,149}$/u);
export const contract = z.object({
  protocol: classification,
  operation: token,
  path: route.optional(),
  request: token.optional(),
  response: token.optional(),
  version: token.optional(),
}).strict();

// Adaptador opcional para manifiestos estáticos. La identidad del servicio por sí sola
// no basta: las dos observaciones deben compartir protocolo, operación y ruta.
export const integrationObservations = z.array(z.object({
  direction: z.enum(["CONSUMES", "PROVIDES"]),
  service: token,
  contract,
  ambiguous: z.boolean().default(false),
}).strict()).max(20);

export const evidence = z.object({
  id: identifier, projectId: identifier, reportId: identifier,
  file: z.string().max(1024).nullable(), kind: classification, digest: z.string().max(128),
  observation: z.string().max(800), scope: z.literal("STATIC"),
  limitation: z.string().max(300),
}).strict();

export const candidate = z.object({
  consumerId: identifier, providerId: identifier, type: classification,
  contract, evidenceIds: z.array(identifier).min(1).max(8),
  compatibility: z.enum(["COMPATIBLE", "INCOMPATIBLE", "UNKNOWN"]),
}).strict();

export const proposal = candidate.extend({
  description: z.string().min(1).max(500),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
}).strict();

export const analystResult = z.object({
  proposals: z.array(proposal).max(40),
  findings: z.array(z.string().max(500)).max(20),
  limitations: z.array(z.string().max(300)).max(12),
}).strict();

export const verifierResult = z.object({
  verdicts: z.array(z.object({
    index: z.number().int().nonnegative(),
    verdict: z.enum(["APPROVED", "REJECTED", "INSUFFICIENT"]),
    reason: z.string().min(1).max(500),
    correction: z.string().max(500).nullable(),
  }).strict()).max(40),
  limitations: z.array(z.string().max(300)).max(12),
}).strict();

export const impactCategories = [
  "POSSIBLE_MODIFICATION", "INSPECTION", "CONTRACT_VALIDATION", "TESTS", "NO_IDENTIFIED_IMPACT", "UNKNOWN",
] as const;

export const impactResult = z.object({
  assessments: z.array(z.object({
    nodeId: identifier, categories: z.array(z.enum(impactCategories)).min(1).max(4),
    reason: z.string().min(1).max(500), evidenceIds: z.array(identifier).max(8),
  }).strict()).max(graphLimits.nodes),
  limitations: z.array(z.string().max(300)).max(12),
}).strict();

export const baseEdge = z.object({
  id: identifier, consumerId: identifier, providerId: identifier, type: classification,
  scope: classification.nullable(), description: z.string().max(800),
  source: z.enum(["DECLARED", "DETECTED"]), review: z.enum(["PENDING", "CONFIRMED", "REJECTED"]),
  outdated: z.boolean(), contract: contract.nullable(), evidence: z.array(evidence).max(8),
  confidence: z.string().nullable(),
}).strict();

export const graphSnapshot = z.object({
  nodes: z.array(z.object({
    id: identifier, name: z.string(), kind: z.enum(["PROJECT", "EXTERNAL"]),
    projectId: identifier.nullable(), archived: z.boolean(), service: token.nullable(),
  }).strict()).max(graphLimits.nodes),
  edges: z.array(baseEdge).max(graphLimits.edges),
  reports: z.array(z.object({
    nodeId: identifier, projectId: identifier, analysisId: identifier, version: z.number().int(),
    fingerprint: z.string(), eligibleForAi: z.boolean(),
    classification: z.json(), technologies: z.json(), modules: z.json(),
    findings: z.array(z.object({ title: z.string(), summary: z.string(), evidenceIds: z.array(identifier) })),
    agents: z.array(identifier), skills: z.array(identifier),
    integrations: z.array(z.object({ observation: integrationObservations.element, evidenceId: identifier })).max(40),
    evidence: z.array(evidence).max(80),
  }).strict()).max(graphLimits.nodes),
}).strict();

export const analysisRequest = z.object({
  kind: z.enum(["GRAPH", "IMPACT"]),
  mode: z.enum(["LOCAL_INVENTORY", "INTELLIGENT"]),
  scope: z.enum(["CONFIRMED", "EXPANDED"]).default("CONFIRMED"),
  targets: z.array(identifier).max(8).default([]),
  change: z.string().trim().max(500).default(""),
  consent: z.boolean().default(false),
}).strict().refine((value) => value.kind === "IMPACT" ? value.targets.length > 0 : value.targets.length === 0)
  .refine((value) => new Set(value.targets).size === value.targets.length)
  .refine((value) => value.mode !== "INTELLIGENT" || value.consent);

export type Snapshot = z.infer<typeof graphSnapshot>;
export type Candidate = z.infer<typeof candidate>;

export function relationCandidates(snapshot: Snapshot): Candidate[] {
  const providers = snapshot.reports.flatMap((report) => report.integrations
    .filter(({ observation }) => observation.direction === "PROVIDES" && !observation.ambiguous)
    .map((integration) => ({ ...integration, nodeId: report.nodeId })));
  const result = new Map<string, Candidate>();
  for (const report of snapshot.reports) {
    for (const { observation, evidenceId } of report.integrations) {
      if (observation.direction !== "CONSUMES" || observation.ambiguous) continue;
      const required = observation.contract;
      const targets = providers.filter(({ observation: supplied, nodeId }) => nodeId !== report.nodeId
        && supplied.service === observation.service && supplied.contract.protocol === required.protocol
        && supplied.contract.operation === required.operation && supplied.contract.path === required.path);
      const external = snapshot.nodes.filter((node) => node.kind === "EXTERNAL" && !node.archived
        && node.service === observation.service);
      if (targets.length + external.length !== 1) continue;
      const target = targets[0];
      const providerId = target?.nodeId ?? external[0]!.id;
      const comparable = (["request", "response", "version"] as const)
        .filter((key) => required[key] !== undefined && target?.observation.contract[key] !== undefined);
      const compatibility = comparable.some((key) => required[key] !== target?.observation.contract[key])
        ? "INCOMPATIBLE" : comparable.length ? "COMPATIBLE" : "UNKNOWN";
      const info: Candidate = { consumerId: report.nodeId, providerId, type: required.protocol,
        contract: required, evidenceIds: target ? [evidenceId, target.evidenceId] : [evidenceId], compatibility };
      const key = JSON.stringify([info.consumerId, providerId, required]);
      if (!result.has(key) && result.size < 80) result.set(key, info);
    }
  }
  return [...result.values()];
}
