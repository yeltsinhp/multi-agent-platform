import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  OpenCodeAdapter,
  createLocalOnlyFetch,
  validateLocalEndpoint,
  type CancellationResult,
  type EngineSession,
  type PromptResult,
} from "../../packages/opencode-adapter/src/index.js";

function client(overrides: Record<string, unknown> = {}) {
  const base = {
    server: { info: vi.fn().mockResolvedValue({ version: "2.4.3" }) },
    session: {
      create: vi.fn().mockResolvedValue({ id: "ses_test" }),
      prompt: vi.fn().mockResolvedValue({}),
      context: vi.fn().mockResolvedValue([
        { type: "assistant", content: [{ type: "text", text: "respuesta" }] },
      ]),
      interrupt: vi.fn().mockResolvedValue({ interrupted: true }),
    },
    experimental: { session: { wait: vi.fn().mockResolvedValue({}) } },
  };
  return Object.assign(base, overrides);
}

describe("validación del endpoint local", () => {
  it.each([
    "http://127.0.0.1:19474",
    "http://localhost:19474",
    "http://[::1]:19474",
  ])("acepta %s", (endpoint) => {
    expect(validateLocalEndpoint(endpoint).protocol).toBe("http:");
  });

  it.each([
    ["servidor externo", "http://example.com:19474"],
    ["URL inválida", "no-es-url"],
    ["HTTPS no permitido", "https://localhost:19474"],
    ["protocolo file", "file:///tmp/opencode"],
    ["credenciales embebidas", "http://user:password@localhost:19474"],
    ["host que intenta parecer local", "http://localhost.example.com:19474"],
  ])("rechaza %s", (_name, endpoint) => {
    expect(() => validateLocalEndpoint(endpoint)).toThrow();
  });

  it("impide solicitudes externas antes de usar la red", async () => {
    const transport = vi.fn<typeof fetch>();
    const localFetch = createLocalOnlyFetch(transport);
    await expect(localFetch("http://example.com")).rejects.toThrow("servidor no local");
    expect(transport).not.toHaveBeenCalled();
  });

  it("desactiva y rechaza redirecciones HTTP", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 302, headers: { location: "http://example.com" } }),
    );
    const localFetch = createLocalOnlyFetch(transport);
    await expect(localFetch("http://localhost:19474/api/info"))
      .rejects.toThrow("redirección rechazada");
    expect(transport).toHaveBeenCalledWith(
      "http://localhost:19474/api/info",
      { redirect: "manual" },
    );
  });
});

describe("contrato de OpenCodeAdapter con cliente simulado", () => {
  it("crea una sesión y conserva el directorio solicitado", async () => {
    const mock = client();
    const result = await OpenCodeAdapter.fromClient(mock).createSession("C:\\sandbox", "prueba");
    expect(result).toEqual({ id: "ses_test", directory: "C:\\sandbox" });
    expectTypeOf(result).toEqualTypeOf<EngineSession>();
  });

  it("acepta un directorio canónico dentro de la raíz autorizada", async () => {
    const root = await mkdtemp(join(tmpdir(), "map-adapter-"));
    const project = join(root, "project");
    await mkdir(project);
    const result = await OpenCodeAdapter.fromClient(client(), [root])
      .createSession(project, "prueba");
    expect(result.directory).toBe(project);
  });

  it("rechaza directorios fuera de la raíz autorizada", async () => {
    const root = await mkdtemp(join(tmpdir(), "map-adapter-root-"));
    const outside = await mkdtemp(join(tmpdir(), "map-adapter-outside-"));
    await expect(OpenCodeAdapter.fromClient(client(), [root]).createSession(outside, "prueba"))
      .rejects.toThrow("Directorio de sesión no autorizado");
  });

  it.each([
    ["sin ID", { id: "" }],
    ["respuesta incompleta", {}],
    ["respuesta inesperada", null],
  ])("rechaza creación %s", async (_name, response) => {
    const mock = client();
    mock.session.create.mockResolvedValueOnce(response);
    await expect(OpenCodeAdapter.fromClient(mock).createSession("C:\\sandbox", "prueba"))
      .rejects.toThrow("Respuesta inválida");
  });

  it("propaga el error del cliente al crear una sesión", async () => {
    const mock = client();
    mock.session.create.mockRejectedValueOnce(new Error("connection refused"));
    await expect(OpenCodeAdapter.fromClient(mock).createSession("x", "prueba"))
      .rejects.toThrow("connection refused");
  });

  it("devuelve una respuesta de prompt tipada", async () => {
    const result = await OpenCodeAdapter.fromClient(client()).prompt("ses_test", "hola");
    expect(result).toEqual({ sessionId: "ses_test", text: "respuesta" });
    expectTypeOf(result).toEqualTypeOf<PromptResult>();
  });

  it.each([
    ["vacía", [{ type: "assistant", content: [{ type: "text", text: "" }] }]],
    ["sin asistente", [{ type: "user", content: [] }]],
    ["contexto inesperado", { messages: [] }],
    ["contenido inesperado", [{ type: "assistant", content: null }]],
  ])("rechaza respuesta %s", async (_name, context) => {
    const mock = client();
    mock.session.context.mockResolvedValueOnce(context);
    await expect(OpenCodeAdapter.fromClient(mock).prompt("ses_test", "hola")).rejects.toThrow();
  });

  it.each([
    "401 Unauthorized",
    "429 rate limit",
    "connection refused",
    "request aborted by timeout",
  ])("propaga error de ejecución: %s", async (message) => {
    const mock = client();
    mock.session.prompt.mockRejectedValueOnce(new Error(message));
    await expect(OpenCodeAdapter.fromClient(mock).prompt("ses_test", "hola"))
      .rejects.toThrow(message);
  });

  it.each([401, 429])("conserva el estado %s devuelto en el contexto del proveedor", async (status) => {
    const mock = client();
    mock.session.context.mockResolvedValueOnce([
      { type: "assistant", content: [], error: { status, message: "detalle interno" } },
    ]);
    await expect(OpenCodeAdapter.fromClient(mock).prompt("ses_test", "fixture"))
      .rejects.toMatchObject({ status, message: "El proveedor bloqueó la generación" });
  });

  it("transmite AbortSignal a prompt, espera y contexto", async () => {
    const mock = client();
    const controller = new AbortController();
    await OpenCodeAdapter.fromClient(mock).prompt("ses_test", "hola", controller.signal);
    expect(mock.session.prompt).toHaveBeenCalledWith(
      { sessionID: "ses_test", text: "hola" },
      { signal: controller.signal },
    );
    expect(mock.experimental.session.wait).toHaveBeenCalledWith(
      { sessionID: "ses_test" },
      { signal: controller.signal },
    );
  });

  it("confirma cancelación y devuelve contrato tipado", async () => {
    const result = await OpenCodeAdapter.fromClient(client()).interrupt("ses_test");
    expect(result).toEqual({ sessionId: "ses_test", interrupted: true });
    expectTypeOf(result).toEqualTypeOf<CancellationResult>();
  });

  it.each([
    new Error("session not found"),
    new Error("cancellation failed"),
  ])("propaga errores de cancelación", async (error) => {
    const mock = client();
    mock.session.interrupt.mockRejectedValueOnce(error);
    await expect(OpenCodeAdapter.fromClient(mock).interrupt("ses_missing"))
      .rejects.toThrow(error.message);
  });

  it("rechaza respuesta de cancelación incompleta", async () => {
    const mock = client();
    mock.session.interrupt.mockResolvedValueOnce({});
    await expect(OpenCodeAdapter.fromClient(mock).interrupt("ses_test"))
      .rejects.toThrow("cancelación sin estado");
  });
});
