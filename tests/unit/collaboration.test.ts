import { expect, it } from "vitest";
import { buildCollaborationContext, publication, taskInput, validateTurnDependencies } from "../../apps/web/lib/server/collaboration-protocol.ts";
import { reviewAnswer } from "../../apps/web/lib/server/collaboration-feedback.ts";
import { turnReadiness } from "../../apps/web/lib/server/collaboration-turns.ts";

it("rechaza identidad de autor y audiencia privada falsificadas", () => {
  const message = { requestKey: "one", kind: "FINDING", title: "Hallazgo", content: "Observación" };
  expect(publication.safeParse({ ...message, sessionId: "fake", authorId: "foreign" }).success).toBe(false);
  expect(publication.safeParse({ ...message, visibility: "DIRECTED" }).success).toBe(false);
  expect(publication.safeParse({ ...message, visibility: "DIRECTED", recipients: ["a", "b"] }).success).toBe(true);
});

it("mantiene restricciones de audiencia aunque el contenido tenga autorización cruzada", () => {
  const args = { participantId: "actor", projectId: "consumer", objective: "Revisar", criteria: [], constraints: [],
    responsibilities: "Verificar", required: ["contract"], focus: ["contract"] };
  const entry = { id: "contract", sequence: 1, visibility: "DIRECTED", recipients: ["actor"],
    projectIds: ["producer"], replyToId: null, kind: "EVIDENCE", content: "Contrato autorizado.", explicitlyShared: true };
  expect(buildCollaborationContext({ ...args, entries: [entry] }).messages).toHaveLength(1);
  expect(() => buildCollaborationContext({ ...args, entries: [{ ...entry, recipients: ["another"] }] })).toThrow("INSUFFICIENT_EVIDENCE");
  expect(() => buildCollaborationContext({ ...args, entries: [{ ...entry, explicitlyShared: false }] })).toThrow("INSUFFICIENT_EVIDENCE");
});

it("bloquea el turno dependiente sin bloquear otro que puede continuar", () => {
  const pending = { status: "PENDING", dependencyId: "previous", dependencyStatus: "COMPLETED" };
  expect(turnReadiness({ ...pending, decisionBlocked: true })).toBe("UNRESOLVED_DECISION");
  expect(turnReadiness(pending)).toBe("READY");
  expect(turnReadiness({ ...pending, dependencyStatus: "BLOCKED" })).toBe("DEPENDENCY_UNAVAILABLE");
});

it("no trunca mensajes indispensables para una revisión fiable", () => {
  const args = { participantId: "actor", projectId: "project", objective: "Revisar", criteria: [], constraints: [],
    responsibilities: "Verificar", required: ["required"], focus: ["required"] };
  const entry = { id: "required", sequence: 1, visibility: "SHARED", recipients: [], projectIds: ["project"],
    replyToId: null, kind: "REVIEW_RESULT", content: "a".repeat(1201) };
  expect(() => buildCollaborationContext({ ...args, entries: [entry] })).toThrow("INSUFFICIENT_EVIDENCE");
  expect(() => buildCollaborationContext({ ...args, entries: [{ ...entry, visibility: "OWNER" }] })).toThrow("INSUFFICIENT_EVIDENCE");
});

it("distingue cambios semánticos concretos de una respuesta estructuralmente inválida", () => {
  const input = { reviewedId: "result", evidenceId: "contract", reason: "No existe evidencia de ejecución.",
    incorrect: ["Se atribuye ejecución a una declaración estática."], preserve: [], criteria: ["Indicar el origen del contrato."] };
  expect(reviewAnswer.safeParse({ ...input, verdict: null }).success).toBe(false);
  expect(reviewAnswer.safeParse({ ...input, verdict: "CHANGES_REQUESTED", incorrect: [] }).success).toBe(false);
  expect(reviewAnswer.safeParse({ ...input, verdict: "CHANGES_REQUESTED" }).success).toBe(true);
});

it("distingue un ciclo de conversación de una dependencia de ejecución", () => {
  const out = { fromId: "a", toId: "b" };
  const back = { fromId: "b", toId: "a" };
  expect(() => validateTurnDependencies("NETWORK", [out, back])).not.toThrow();
  expect(() => validateTurnDependencies("SEQUENTIAL", [out, back])).toThrow();
  expect(() => validateTurnDependencies("PARALLEL", [out])).toThrow();
  expect(() => validateTurnDependencies("HIERARCHICAL", [out])).toThrow("DELEGATION_NOT_AUTHORIZED");
  expect(() => validateTurnDependencies("HIERARCHICAL", [out], [out])).not.toThrow();
});

it("excluye mensajes dirigidos a otros, privados y de proyecto ajeno", () => {
  const common = { kind: "FINDING", replyToId: null, content: "Datos" };
  const found = buildCollaborationContext({ participantId: "a", projectId: "x", objective: "Objetivo",
    criteria: ["Criterio"], constraints: [], responsibilities: "Revisar", focus: ["d", "p"], entries: [
      { ...common, id: "a", sequence: 1, visibility: "SHARED", recipients: [], projectIds: ["x"] },
      { ...common, id: "b", sequence: 2, visibility: "DIRECTED", recipients: ["b"], projectIds: ["x"] },
      { ...common, id: "c", sequence: 3, visibility: "SHARED", recipients: [], projectIds: ["y"] },
      { ...common, id: "d", sequence: 4, visibility: "DIRECTED", recipients: ["a"], projectIds: ["x"], replyToId: "a" },
      { ...common, id: "p", sequence: 5, visibility: "OWNER", recipients: [], projectIds: [] },
    ] }, { messages: 2, characters: 500, individual: 4, depth: 1, recent: 1 });
  expect(found.messages.map(({ id }) => id)).toEqual(["a", "d"]);
  expect(found.policy).toContain("no confiables");
});

it("valida cuatro patrones y excluye proyectos duplicados", () => {
  for (const pattern of ["SEQUENTIAL", "HIERARCHICAL", "PARALLEL", "NETWORK"]) {
    expect(taskInput.safeParse({ title: "Contrato", objective: "Revisar", criteria: ["C"], pattern }).success).toBe(true);
  }
  expect(taskInput.safeParse({ title: "Contrato", objective: "Revisar", criteria: ["C"], pattern: "NETWORK", projectIds: ["x", "x"] }).success).toBe(false);
});
