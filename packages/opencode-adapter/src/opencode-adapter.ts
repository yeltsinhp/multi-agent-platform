import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import type { ExecutionEngine, EngineSession, PromptResult } from "./types.js";

type Client = ReturnType<typeof OpenCode.make>;

export class OpenCodeAdapter implements ExecutionEngine {
  readonly #client: Client;
  private constructor(client: Client) { this.#client = client; }

  static async connect(): Promise<OpenCodeAdapter> {
    const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
    const url = new URL(endpoint.url);
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost" && url.hostname !== "::1") {
      throw new Error(`Se rechazó un servidor no local: ${url.hostname}`);
    }
    return new OpenCodeAdapter(OpenCode.make({
      baseUrl: endpoint.url,
      headers: Service.headers(endpoint),
    }));
  }

  async health(): Promise<{ version: string; ready: boolean }> {
    const info = await this.#client.server.info();
    return { version: info.version, ready: true };
  }

  async createSession(directory: string, title: string, agent?: string): Promise<EngineSession> {
    const session = await this.#client.session.create({
      title,
      location: { directory },
      ...(agent === undefined ? {} : { agent }),
    });
    return { id: session.id, directory };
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
    const assistant = context.findLast((message) => message.type === "assistant");
    if (assistant === undefined || assistant.type !== "assistant") {
      throw new Error(`La sesión ${sessionId} finalizó sin respuesta del asistente`);
    }
    const response = assistant.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    if (response.length === 0) throw new Error(`La sesión ${sessionId} no produjo texto`);
    return { sessionId, text: response };
  }

  async interrupt(sessionId: string): Promise<void> {
    await this.#client.session.interrupt({ sessionID: sessionId });
  }

  async close(): Promise<void> {
    // El servicio compartido no pertenece al adaptador y no debe detenerse.
  }
}
