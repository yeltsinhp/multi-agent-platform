import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { ModelResolver, ModelResolutionError, type ModelRef } from "./model-resolver.ts";
import { retryAfterMilliseconds } from "../../core/src/provider-errors.ts";
import type {
  CancellationResult,
  ExecutionEngine,
  EngineSession,
  PromptResult,
} from "./types.js";

interface AdapterClient {
  model?: ConstructorParameters<typeof ModelResolver>[0];
  server: { info(): Promise<unknown> };
  session: {
    active?(input: unknown, options?: { signal: AbortSignal }): Promise<unknown>;
    create(input: unknown): Promise<unknown>;
    prompt(input: unknown, options?: { signal: AbortSignal }): Promise<unknown>;
    context(input: unknown, options?: { signal: AbortSignal }): Promise<unknown>;
    interrupt(input: unknown): Promise<unknown>;
    log?(input: { sessionID: string; follow: boolean }, options: { signal: AbortSignal }): AsyncIterable<{ type: string }>;
  };
  experimental: {
    session: {
      wait(input: unknown, options?: { signal: AbortSignal }): Promise<unknown>;
    };
  };
}

const allowedLocalHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

function record(value: unknown, description: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Respuesta inválida de OpenCode: ${description}`);
  }
  return value as Record<string, unknown>;
}

export function validateLocalEndpoint(rawEndpoint: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(rawEndpoint);
  } catch {
    throw new Error("URL de OpenCode inválida");
  }
  if (endpoint.protocol !== "http:") {
    throw new Error(`Protocolo de OpenCode no permitido: ${endpoint.protocol}`);
  }
  if (!allowedLocalHosts.has(endpoint.hostname.toLowerCase())) {
    throw new Error(`Se rechazó un servidor no local: ${endpoint.hostname}`);
  }
  if (endpoint.username !== "" || endpoint.password !== "") {
    throw new Error("La URL de OpenCode no debe incluir credenciales");
  }
  return endpoint;
}

export function createLocalOnlyFetch(fetchImplementation: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
    validateLocalEndpoint(rawUrl);
    const response = await fetchImplementation(input, { ...init, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      throw new Error("OpenCode intentó redirigir la solicitud; redirección rechazada");
    }
    if (response.url !== "") validateLocalEndpoint(response.url);
    if (response.status === 401 || response.status === 429) {
      const retryAfterMs = retryAfterMilliseconds(response.headers.get("retry-after"));
      await response.body?.cancel().catch(() => undefined);
      throw Object.assign(new Error("El servicio rechazó la solicitud"), { status: response.status, retryAfterMs });
    }
    return response;
  }) as typeof fetch;
}

export class OpenCodeAdapter implements ExecutionEngine {
  readonly #client: AdapterClient;
  readonly #allowedRoots: readonly string[];
  private constructor(client: AdapterClient, allowedRoots: readonly string[]) {
    this.#client = client;
    this.#allowedRoots = allowedRoots;
  }

  static async connect(options: { allowedRoots?: readonly string[] } = {}): Promise<OpenCodeAdapter> {
    const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
    const url = validateLocalEndpoint(endpoint.url);
    return new OpenCodeAdapter(OpenCode.make({
      baseUrl: url.href,
      fetch: createLocalOnlyFetch(globalThis.fetch),
      headers: Service.headers(endpoint),
    }) as AdapterClient, options.allowedRoots ?? [resolve("sandbox")]);
  }

  /** Punto de composición para pruebas contractuales sin red ni modelos. */
  static fromClient(client: AdapterClient, allowedRoots: readonly string[] = []): OpenCodeAdapter {
    return new OpenCodeAdapter(client, allowedRoots);
  }

  async health(): Promise<{ version: string; ready: boolean }> {
    const info = record(await this.#client.server.info(), "health sin objeto");
    if (typeof info.version !== "string" || info.version.length === 0) {
      throw new Error("Respuesta inválida de OpenCode: health sin versión");
    }
    return { version: info.version, ready: true };
  }

  async #directory(directory: string): Promise<string> {
    if (this.#allowedRoots.length > 0) {
      const canonicalDirectory = await realpath(directory);
      const canonicalRoots = await Promise.all(this.#allowedRoots.map((root) => realpath(root)));
      const authorized = canonicalRoots.some((root) => {
        const child = relative(root, canonicalDirectory);
        return child === "" || (!child.startsWith("..") && !isAbsolute(child));
      });
      if (!authorized) {
        throw new Error(`Directorio de sesión no autorizado: ${canonicalDirectory}`);
      }
      directory = canonicalDirectory;
    }
    return directory;
  }

  async modelCatalog(directory: string) {
    if (this.#client.model === undefined) throw new ModelResolutionError("MODEL_CATALOG_UNAVAILABLE");
    return new ModelResolver(this.#client.model, await this.#directory(directory)).catalog();
  }

  async resolveModel(directory: string, explicit = process.env.OPENCODE_MODEL) {
    if (this.#client.model === undefined) throw new ModelResolutionError("MODEL_CATALOG_UNAVAILABLE");
    return new ModelResolver(this.#client.model, await this.#directory(directory)).resolve(explicit);
  }

  async createSession(directory: string, title: string, agent?: string, model?: ModelRef): Promise<EngineSession> {
    directory = await this.#directory(directory);
    const response = record(await this.#client.session.create({
      title,
      location: { directory },
      ...(agent === undefined ? {} : { agent }),
      ...(model === undefined ? {} : {
        model, permissions: [{ action: "*", resource: "*", effect: "deny" }],
      }),
    }), "sesión incompleta");
    if (typeof response.id !== "string" || response.id.length === 0) {
      throw new Error("Respuesta inválida de OpenCode: sesión sin identificador");
    }
    return { id: response.id, directory };
  }

  async prompt(sessionId: string, text: string, signal?: AbortSignal): Promise<PromptResult> {
    await this.#client.session.prompt(
      { sessionID: sessionId, text },
      signal === undefined ? undefined : { signal },
    );
    await this.#client.experimental.session.wait(
      { sessionID: sessionId },
      signal === undefined ? undefined : { signal },
    );
    const context = await this.#client.session.context(
      { sessionID: sessionId },
      signal === undefined ? undefined : { signal },
    );
    if (!Array.isArray(context)) {
      throw new Error(`Respuesta inválida de OpenCode: contexto inesperado para ${sessionId}`);
    }
    const assistant = context.findLast((message) =>
      typeof message === "object" && message !== null
      && (message as Record<string, unknown>).type === "assistant");
    if (assistant === undefined) {
      throw new Error(`La sesión ${sessionId} finalizó sin respuesta del asistente`);
    }
    const assistantMessage = record(assistant, "mensaje de asistente incompleto");
    const failure = assistantMessage.error;
    if (typeof failure === "object" && failure !== null && "status" in failure
      && (failure.status === 401 || failure.status === 429)) {
      const kind = failure.status === 401 ? "AUTH"
        : "type" in failure && failure.type === "provider.free-limit" ? "USAGE_LIMIT" : "RATE_LIMIT";
      const retryAfterMs = "retryAfterMs" in failure && typeof failure.retryAfterMs === "number"
        && Number.isFinite(failure.retryAfterMs) && failure.retryAfterMs > 0
        ? Math.min(failure.retryAfterMs, 86_400_000 * 365) : undefined;
      throw Object.assign(new Error("El proveedor bloqueó la generación"), {
        status: failure.status, kind, retryAfterMs,
      });
    }
    const content = assistantMessage.content;
    if (!Array.isArray(content)) {
      throw new Error(`Respuesta inválida de OpenCode: contenido inesperado para ${sessionId}`);
    }
    const response = content
      .filter((part) => typeof part === "object" && part !== null
        && (part as Record<string, unknown>).type === "text"
        && typeof (part as Record<string, unknown>).text === "string")
      .map((part) => String((part as Record<string, unknown>).text))
      .join("\n");
    if (response.length === 0) throw new Error(`La sesión ${sessionId} no produjo texto`);
    const rawModel = assistantMessage.model;
    const model = typeof rawModel === "object" && rawModel !== null
      && "providerID" in rawModel && typeof rawModel.providerID === "string"
      && "id" in rawModel && typeof rawModel.id === "string"
      ? { providerID: rawModel.providerID, id: rawModel.id } : undefined;
    return { sessionId, text: response, ...(model === undefined ? {} : { model }) };
  }

  async interrupt(sessionId: string): Promise<CancellationResult> {
    const response = record(
      await this.#client.session.interrupt({ sessionID: sessionId }),
      "cancelación incompleta",
    );
    if (typeof response.interrupted !== "boolean") {
      throw new Error("Respuesta inválida de OpenCode: cancelación sin estado");
    }
    return { sessionId, interrupted: response.interrupted };
  }

  async isActive(sessionId: string, signal?: AbortSignal): Promise<boolean> {
    if (this.#client.session.active === undefined) throw new Error("Actividad no disponible");
    const sessions = record(await this.#client.session.active(
      {}, signal === undefined ? undefined : { signal },
    ), "actividad de sesiones inválida");
    return Object.hasOwn(sessions, sessionId);
  }

  async observedRetries(sessionId: string): Promise<number | null> {
    if (this.#client.session.log === undefined) return null;
    try {
      let count = 0;
      for await (const item of this.#client.session.log(
        { sessionID: sessionId, follow: false }, { signal: AbortSignal.timeout(2_000) },
      )) {
        if (item.type === "session.retry.scheduled") count++;
      }
      return count;
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    // El servicio compartido no pertenece al adaptador y no debe detenerse.
  }
}
