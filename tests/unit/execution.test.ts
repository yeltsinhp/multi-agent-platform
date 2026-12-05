import { describe, expect, it } from "vitest";
import {
  classifyEngineError,
  handleEngineFailure,
  pending,
  transition,
} from "../../packages/core/src/execution.js";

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

  it("transiciona una ejecución activa a cancelada", () => {
    const running = { id: "x", state: "RUNNING" as const, updatedAt: "2026-01-01", attempt: 1 };
    expect(transition(running, "CANCELLED").state).toBe("CANCELLED");
  });

  it("clasifica errores simulados sin agotar proveedores", () => {
    expect(classifyEngineError(new Error("401 Unauthorized"))).toBe("AUTHENTICATION");
    expect(classifyEngineError(new Error("429 quota exceeded"))).toBe("RATE_LIMIT");
    expect(classifyEngineError(new Error("request timeout"))).toBe("TIMEOUT");
  });

  it("bloquea la ejecución y pausa asignaciones ante autenticación o cuota", () => {
    const running = { id: "x", state: "RUNNING" as const, updatedAt: "2026-01-01", attempt: 1 };
    const auth = handleEngineFailure(running, new Error("401 Unauthorized"));
    const quota = handleEngineFailure(running, new Error("429 rate limit"));
    expect(auth.execution.state).toBe("BLOCKED");
    expect(auth.pauseNewAssignments).toBe(true);
    expect(quota.execution.state).toBe("BLOCKED");
    expect(quota.pauseNewAssignments).toBe(true);
  });

  it("marca otros errores como fallidos sin pausa global", () => {
    const running = { id: "x", state: "RUNNING" as const, updatedAt: "2026-01-01", attempt: 1 };
    const failure = handleEngineFailure(running, new Error("connection refused"));
    expect(failure.execution.state).toBe("FAILED");
    expect(failure.pauseNewAssignments).toBe(false);
  });
});
