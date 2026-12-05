import { OpenCode } from "@opencode/client";
import { Service, type Endpoint } from "@opencode/client/service";
import { ModelResolver, type ModelRef } from "./model-resolver.ts";

const allowedLocalHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

function validateDiagnosticEndpoint(rawEndpoint: string): URL {
  const endpoint = new URL(rawEndpoint);
  if (
    endpoint.protocol !== "http:"
    || !allowedLocalHosts.has(endpoint.hostname.toLowerCase())
    || endpoint.username !== ""
    || endpoint.password !== ""
  ) {
    throw new Error("Endpoint local no permitido");
  }
  return endpoint;
}

function createDiagnosticFetch(fetchImplementation: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
    validateDiagnosticEndpoint(rawUrl);
    const response = await fetchImplementation(input, { ...init, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      throw new Error("Redirección no permitida");
    }
    if (response.url !== "") validateDiagnosticEndpoint(response.url);
    return response;
  }) as typeof fetch;
}

export async function observeOpenCode(directory: string, configured?: string) {
  const checkedAt = new Date().toISOString();
  const requested = configured && /^[\w.-]+\/[\w./:-]{1,150}$/u.test(configured) ? configured : null;
  const base = { engine: "opencode", source: "OPENCODE_PUBLIC_API", checkedAt, requested, version: null as string | null,
    service: "UNREACHABLE", authentication: "UNKNOWN", providers: [] as { id: string; activation: string }[],
    models: [] as (ModelRef & { enabled: boolean; deprecated: boolean })[], defaultModel: null as ModelRef | null,
    resolved: null as ModelRef | null, catalog: "NOT_VALIDATED", selection: "NOT_VALIDATED" };
  try {
    const endpoint = await Service.discover({ version: (version) => version.startsWith("2.") });
    if (!endpoint) return { ...base, service: "UNKNOWN" };
    const client = OpenCode.make({ baseUrl: validateDiagnosticEndpoint(endpoint.url).href,
      headers: Service.headers(endpoint.auth === undefined ? { url: endpoint.url } : { url: endpoint.url, auth: endpoint.auth }),
      fetch: createDiagnosticFetch(globalThis.fetch) });
    const signal = AbortSignal.timeout(5_000);
    const { version } = await client.server.info({ signal });
    const available = { ...base, service: "AVAILABLE", version: /^2\.[\w.-]{1,32}$/u.test(version) ? version : null };
    try {
      const resolver = new ModelResolver(client.model, directory);
      const [catalog, providers] = await Promise.all([resolver.catalog(),
        client.provider.list({ location: { directory } }, { signal })]);
      const safeId = (value: string) => /^[\w./:-]{1,150}$/u.test(value);
      const ref = (item: ModelRef) => ({ id: item.id, providerID: item.providerID });
      const models = catalog.models.filter((item) => safeId(item.id) && safeId(item.providerID))
        .slice(0, 1000).map((item) => ({ ...ref(item), enabled: item.enabled, deprecated: item.deprecated }));
      const resolved = configured && !requested ? null : resolver.select(catalog, requested ?? undefined);
      return { ...available, catalog: "OBSERVED", complete: models.length === catalog.models.length,
        selection: resolved ? "AVAILABLE" : "UNAVAILABLE",
        providers: providers.data.filter(({ id }) => safeId(id)).slice(0, 100).map(({ id, activation }) => ({ id, activation })),
        models, defaultModel: catalog.defaultModel && safeId(catalog.defaultModel.id) && safeId(catalog.defaultModel.providerID)
          ? ref(catalog.defaultModel) : null, resolved: resolved ? ref(resolved.model) : null };
    } catch (error) {
      return { ...available, authentication: (error as { status?: number })?.status === 401 ? "AUTH_REQUIRED" : "UNKNOWN" };
    }
  } catch (error) {
    return { ...base, authentication: (error as { status?: number })?.status === 401 ? "AUTH_REQUIRED" : "UNKNOWN" };
  }
}

export type OpenCodeDiagnosticStatus =
  | "CONNECTED"
  | "DISCONNECTED"
  | "NOT_CONFIGURED"
  | "ERROR";

export interface OpenCodeDiagnostic {
  status: OpenCodeDiagnosticStatus;
  version: string | null;
  checkedAt: string;
  message: string;
}

export interface OpenCodeDiagnosticDependencies {
  discover(): Promise<Endpoint | undefined>;
  health(endpoint: Endpoint, signal: AbortSignal): Promise<{ version: string }>;
}

const defaultDependencies: OpenCodeDiagnosticDependencies = {
  async discover() {
    const endpoint = await Service.discover({
      version: (version) => version.startsWith("2."),
    });
    if (endpoint === undefined) return undefined;
    return endpoint.auth === undefined
      ? { url: endpoint.url }
      : { url: endpoint.url, auth: endpoint.auth };
  },
  async health(endpoint, signal) {
    const url = validateDiagnosticEndpoint(endpoint.url);
    const client = OpenCode.make({
      baseUrl: url.href,
      headers: Service.headers(endpoint),
      fetch: createDiagnosticFetch(globalThis.fetch),
    });
    return client.server.info({ signal });
  },
};

function isConnectionFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /ECONNREFUSED|fetch failed|connection refused|ENOTFOUND/i.test(message);
}

export async function diagnoseOpenCode(
  options: {
    timeoutMs?: number;
    dependencies?: OpenCodeDiagnosticDependencies;
  } = {},
): Promise<OpenCodeDiagnostic> {
  const checkedAt = new Date().toISOString();
  const dependencies = options.dependencies ?? defaultDependencies;
  let endpoint: Endpoint | undefined;
  try {
    endpoint = await dependencies.discover();
    if (endpoint === undefined) {
      return {
        status: "NOT_CONFIGURED",
        version: null,
        checkedAt,
        message: "No se encontró un servicio local configurado.",
      };
    }
    validateDiagnosticEndpoint(endpoint.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 2_000);
    try {
      const health = await dependencies.health(endpoint, controller.signal);
      if (typeof health.version !== "string" || health.version.length === 0) {
        throw new Error("Respuesta de versión inválida");
      }
      return {
        status: "CONNECTED",
        version: health.version,
        checkedAt,
        message: "Servicio local disponible.",
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return {
      status: isConnectionFailure(error) ? "DISCONNECTED" : "ERROR",
      version: null,
      checkedAt,
      message: timedOut
        ? "La comprobación local excedió el tiempo permitido."
        : isConnectionFailure(error)
          ? "El servicio local no responde."
          : "No fue posible comprobar el servicio local.",
    };
  }
}
