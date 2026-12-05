import { randomUUID } from "node:crypto";
import type { ExecutionEngine } from "@multi-agent-platform/opencode-adapter";

const model = { id: "simulated", providerID: "test" };
export type FeedbackPrompt = { inputId: string; evidence: { id: string }; round: number; publications?: [string, string]; context: {
  responsibilities: string; messages: { id: string; kind: string; content: string }[];
}; acceptanceCriteria?: { id: string; evidenceType: string; description: string; required: boolean }[] };

export function mockFeedbackEngine(answer: (prompt: FeedbackPrompt) => unknown | Promise<unknown>, confirm = true) {
  const stopped: string[] = [];
  const active = new Set<string>(["unrelated"]);
  const engine: ExecutionEngine = {
    async health() { return { version: "fixture", ready: true }; },
    async resolveModel() { return { requested: null, model, name: "Fixture", source: "OPENCODE_DEFAULT", resolvedAt: new Date().toISOString() }; },
    async createSession(directory) { return { directory, id: randomUUID() }; },
    async prompt(id, body) {
      active.add(id);
      const parsed = JSON.parse(body.split("\nDatos: ")[1]!) as FeedbackPrompt;
      const result = await answer(parsed);
      active.delete(id);
      return { sessionId: id, text: JSON.stringify(result), model };
    },
    ...(confirm ? { async isActive(id: string) { return active.has(id); } } : {}),
    async interrupt(id) { stopped.push(id); return { sessionId: id, interrupted: active.delete(id) }; },
    async close() {},
  };
  return { engine, stopped, active };
}

export const fixtureReview = (prompt: FeedbackPrompt, verdict: "APPROVED" | "CHANGES_REQUESTED") => ({
  reviewedId: prompt.inputId, evidenceId: prompt.evidence.id, verdict, reason: "El informe solo contiene evidencia estática.",
  incorrect: verdict === "APPROVED" ? [] : ["No existe una prueba de runtime que respalde la afirmación."],
  preserve: ["Mantener el alcance del contrato original."],
  criteria: verdict === "APPROVED" ? [] : ["Separar requisitos declarativos de observaciones de runtime."],
  ...(prompt.acceptanceCriteria ? { evaluations: prompt.acceptanceCriteria.map(({ id }) => ({
    criterionId: id, status: verdict === "APPROVED" ? "SATISFIED" : "NOT_SATISFIED",
    evidenceIds: [prompt.evidence.id], reason: "Evaluación individual del fixture controlado.",
  })) } : {}),
});
