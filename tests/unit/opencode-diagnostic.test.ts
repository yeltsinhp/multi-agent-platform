import { describe, expect, it } from "vitest";
import {
  diagnoseOpenCode,
  type OpenCodeDiagnosticDependencies,
} from "../../packages/opencode-adapter/src/index.js";

function dependencies(
  health: OpenCodeDiagnosticDependencies["health"],
): OpenCodeDiagnosticDependencies {
  return {
    discover: async () => ({ url: "http://127.0.0.1:19474" }),
    health,
  };
}

describe("diagnóstico OpenCode sin prompts", () => {
  it("informa servicio conectado y versión", async () => {
    const result = await diagnoseOpenCode({
      dependencies: dependencies(async () => ({ version: "2.4.3" })),
    });
    expect(result).toMatchObject({ status: "CONNECTED", version: "2.4.3" });
  });

  it("informa configuración ausente", async () => {
    const result = await diagnoseOpenCode({
      dependencies: {
        discover: async () => undefined,
        health: async () => ({ version: "unused" }),
      },
    });
    expect(result.status).toBe("NOT_CONFIGURED");
  });

  it("informa servicio desconectado sin exponer el error", async () => {
    const result = await diagnoseOpenCode({
      dependencies: dependencies(async () => {
        throw new Error("ECONNREFUSED secret-internal-detail");
      }),
    });
    expect(result.status).toBe("DISCONNECTED");
    expect(result.message).not.toContain("secret");
  });

  it("informa timeout sanitizado", async () => {
    const result = await diagnoseOpenCode({
      timeoutMs: 5,
      dependencies: dependencies(async (_endpoint, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")));
        })),
    });
    expect(result).toMatchObject({ status: "ERROR", version: null });
    expect(result.message).toContain("tiempo");
  });

  it("rechaza endpoint externo descubierto", async () => {
    const result = await diagnoseOpenCode({
      dependencies: {
        discover: async () => ({ url: "http://example.com" }),
        health: async () => ({ version: "2.4.3" }),
      },
    });
    expect(result.status).toBe("ERROR");
  });

  it("sanitiza respuestas inesperadas del cliente", async () => {
    const result = await diagnoseOpenCode({
      dependencies: dependencies(async () => ({ version: "" })),
    });
    expect(result).toMatchObject({
      status: "ERROR",
      message: "No fue posible comprobar el servicio local.",
    });
  });
});
