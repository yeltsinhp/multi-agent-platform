import { expect, it } from "vitest";
import { planDocument, scheduleUnits, validatePlan } from "../../apps/web/lib/server/orchestration-plan.ts";

const actors = [
  { id: "author", projectId: "project", assignmentId: "parent", role: "SPECIALIST",
    delegations: [{ fromId: "parent", toId: "child" }] },
  { id: "delegate", projectId: "project", assignmentId: "child", role: "SPECIALIST", delegations: [] },
  { id: "reviewer", projectId: "project", assignmentId: "reviewer", role: "VERIFIER", delegations: [] },
];
const unit = { projectId: "project", participantId: "author", reviewerId: "reviewer", objective: "Analizar el formato", kind: "ANALYSIS",
  dependencies: [], decisionKeys: [], delegateFrom: null, evidence: [{ id: "artifact", digest: "digest" }], promptLimit: 2,
  criteria: ["Indicar limitaciones"] };
const plan = (units: unknown, strategy = "HYBRID") => planDocument.parse({ request: { description: "Revisar informe", strategy, budget: 6 },
  objective: unit.objective, constraints: [], classification: ["analysis"], projects: ["project"], exclusions: [],
  uncertainties: [], pins: [], units });

it("rechaza dependencias circulares y ausentes incluso en red", () => {
  expect(validatePlan(plan([{ ...unit, id: "a", dependencies: ["b"] }, { ...unit, id: "b", dependencies: ["a", "missing"] }], "NETWORK"), actors))
    .toEqual(expect.arrayContaining(["EXECUTION_CYCLE", "UNKNOWN_DEPENDENCY"]));
});

it("solo acepta aristas de delegación explícitas", () => {
  const parent = { ...unit, id: "a" };
  const child = { ...unit, id: "b", participantId: "delegate", delegateFrom: "a", dependencies: ["a"] };
  expect(validatePlan(plan([parent, child], "HIERARCHICAL"), actors)).toEqual([]);
  expect(validatePlan(plan([parent, { ...child, participantId: "author" }]), actors)).toContain("DELEGATION_NOT_AUTHORIZED");
});

it("bloquea únicamente la dependencia de la clave abierta", () => {
  const { units } = plan([{ ...unit, id: "a", decisionKeys: ["exclusive"] }, { ...unit, id: "b" },
    { ...unit, id: "c", dependencies: ["b"] }]);
  const statuses = new Map([["a", "PENDING"], ["b", "PENDING"], ["c", "PENDING"]]);
  expect(scheduleUnits(units, statuses, new Set(["exclusive"])).map(({ id }) => id)).toEqual(["b"]);
  statuses.set("b", "COMPLETED");
  expect(scheduleUnits(units, statuses, new Set(["exclusive"])).map(({ id }) => id)).toEqual(["c"]);
});
