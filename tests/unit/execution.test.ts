import { describe, expect, it } from "vitest";
import { classifyEngineError, pending, transition } from "../../packages/core/src/execution.js";

describe("estado de ejecución", () => {
  it("aplica transiciones válidas y detecta pendientes", () => {
    const initial = { id: "x", state: "PENDING" as const, updatedAt: "2026-01-01", attempt: 1 };
    expect(transition(initial, "RUNNING").state).toBe("RUNNING");
    expect(pending([initial])).toHaveLength(1);
  });

  it("rechaza transiciones inválidas", () => {
    const done = { id: "x", state: "COMPLETED" as const, updatedAt: "2026-01-01", attempt: 1 };
    expect(() => transition(done, "RUNNING")).toThrow("Transición inválida");
  });

  it("clasifica errores simulados sin agotar proveedores", () => {
    expect(classifyEngineError(new Error("401 Unauthorized"))).toBe("AUTHENTICATION");
    expect(classifyEngineError(new Error("429 quota exceeded"))).toBe("RATE_LIMIT");
    expect(classifyEngineError(new Error("request timeout"))).toBe("TIMEOUT");
  });
});
