import { expect, it } from "vitest";
import { classifyProviderError, retryAfterMilliseconds } from "../../packages/core/src/provider-errors.ts";

it("interpreta Retry-After por segundos o fecha HTTP sin inventar un plazo", () => {
  const now = Date.parse("2026-12-04T10:00:00Z");
  expect(retryAfterMilliseconds("15", now)).toBe(15000);
  expect(retryAfterMilliseconds("Fri, 04 Dec 2026 10:01:00 GMT", now)).toBe(60000);
  expect(retryAfterMilliseconds(null, now)).toBeNull();
  expect(retryAfterMilliseconds("no disponible", now)).toBeNull();
});

it.each([
  [{ status: 401 }, "OPENCODE_AUTH"],
  [{ status: 429 }, "OPENCODE_RATE_LIMIT"],
  [{ status: 429, kind: "USAGE_LIMIT" }, "OPENCODE_USAGE_LIMIT"],
  [{ code: "MODEL_UNAVAILABLE" }, "MODEL_UNAVAILABLE"],
  [{ code: "MODEL_CATALOG_UNAVAILABLE" }, "CATALOG_UNAVAILABLE"],
  [{ code: "ECONNREFUSED" }, "SERVICE_UNREACHABLE"],
  [{ code: "ECONNRESET" }, "TRANSPORT_ERROR"],
  [{ code: "WEBSOCKET_CLOSED" }, "WEBSOCKET_CLOSED"],
  [{ name: "TimeoutError" }, "TIMEOUT"],
  [new SyntaxError("detalle privado"), "STRUCTURED_RESPONSE_INVALID"],
  [{ status: 503 }, "ENGINE_ERROR"],
  [new Error("detalle privado"), "UNKNOWN"],
])("clasifica errores sin conservar el mensaje: %j", (error, expected) => {
  expect(classifyProviderError(error)).toMatchObject({ category: expected, retryAfterMs: null });
  expect(JSON.stringify(classifyProviderError(error))).not.toContain("detalle privado");
});
