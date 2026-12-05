export const providerPauseCodes = ["OPENCODE_AUTH", "OPENCODE_RATE_LIMIT", "OPENCODE_USAGE_LIMIT", "OPERATOR_PAUSE"] as const;

export function retryAfterMilliseconds(value: string | null, now = Date.now()) {
  if (!value) return null;
  const delay = /^\d+$/u.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) && delay >= 0 && delay <= 31_536_000_000 ? delay : null;
}

export function classifyProviderError(error: unknown) {
  const info = error as { status?: unknown; kind?: unknown; code?: unknown; name?: unknown; retryAfterMs?: unknown } | null;
  const status = info?.status;
  const delay = info?.retryAfterMs;
  const retryAfterMs = status === 429 && typeof delay === "number" && Number.isFinite(delay) && delay > 0
    ? Math.min(delay, 31_536_000_000) : null;
  const pause = status === 401 ? "OPENCODE_AUTH" : status === 429
    ? info?.kind === "USAGE_LIMIT" ? "OPENCODE_USAGE_LIMIT" : "OPENCODE_RATE_LIMIT" : null;
  const category = pause ?? (info?.code === "MODEL_UNAVAILABLE" ? "MODEL_UNAVAILABLE"
    : info?.code === "MODEL_CATALOG_UNAVAILABLE" ? "CATALOG_UNAVAILABLE"
    : info?.name === "TimeoutError" || info?.code === "ETIMEDOUT" ? "TIMEOUT"
    : info?.name === "AbortError" ? "CANCELLED"
    : info?.code === "ECONNREFUSED" ? "SERVICE_UNREACHABLE"
    : info?.code === "WEBSOCKET_CLOSED" ? "WEBSOCKET_CLOSED"
    : info?.code === "ECONNRESET" || info?.code === "UND_ERR_SOCKET" ? "TRANSPORT_ERROR"
    : error instanceof SyntaxError ? "STRUCTURED_RESPONSE_INVALID"
    : typeof status === "number" && status >= 500 ? "ENGINE_ERROR" : "UNKNOWN");
  return { category, pause, retryAfterMs };
}
