import { describe, expect, it, vi } from "vitest";
import { ModelResolver } from "../../packages/opencode-adapter/src/model-resolver.js";

const alpha = { providerID: "openai", id: "fixture-alpha", enabled: true, name: "Fixture Alpha" };
const beta = { ...alpha, id: "fixture-beta", name: "Fixture Beta" };
const location = { directory: "sandbox-test" };

function resolver(models: unknown = [alpha, beta], fallback: unknown = beta) {
  const client = {
    list: vi.fn().mockResolvedValue({ location, data: models }),
    default: vi.fn().mockResolvedValue({ location, data: fallback }),
  };
  return { client, modelResolver: new ModelResolver(client, location.directory) };
}

describe("resolución del catálogo OpenCode", () => {
  it("prioriza el modelo explícito y no consulta el default para sustituirlo", async () => {
    const { client, modelResolver } = resolver();
    await expect(modelResolver.resolve("openai/fixture-alpha")).resolves.toMatchObject({
      source: "OPENCODE_MODEL", requested: "openai/fixture-alpha", model: { providerID: "openai", id: alpha.id },
    });
    expect(client.default).not.toHaveBeenCalled();
    expect(client.list).toHaveBeenCalledWith({ location }, { signal: expect.any(AbortSignal) });
  });

  it("valida el modelo predeterminado contra el catálogo contextual", async () => {
    await expect(resolver().modelResolver.resolve()).resolves.toMatchObject({
      source: "OPENCODE_DEFAULT", requested: null, model: { providerID: "openai", id: beta.id },
    });
  });

  it.each([
    [[], "openai/fixture-alpha", "MODEL_UNAVAILABLE"],
    [[alpha], "openai/obsolete", "MODEL_UNAVAILABLE"],
    [[{ ...alpha, status: "deprecated" }], "openai/fixture-alpha", "MODEL_UNAVAILABLE"],
    [[{ ...alpha, enabled: false }], "openai/fixture-alpha", "MODEL_UNAVAILABLE"],
    [[alpha, alpha], "openai/fixture-alpha", "MODEL_UNAVAILABLE"],
    [[alpha], "fixture-alpha", "MODEL_INVALID"],
    [[alpha], "unapproved/fixture-alpha", "MODEL_PROVIDER_NOT_AUTHORIZED"],
    [{ unexpected: true }, "openai/fixture-alpha", "MODEL_CATALOG_UNAVAILABLE"],
  ])("no sustituye una selección no utilizable (%#)", async (models, requested, code) => {
    await expect(resolver(models).modelResolver.resolve(requested)).rejects.toMatchObject({ code });
  });

  it("identifica defaults ausentes y rechaza el de otro proveedor", async () => {
    await expect(resolver([alpha], null).modelResolver.resolve())
      .rejects.toMatchObject({ code: "MODEL_DEFAULT_UNAVAILABLE" });
    await expect(resolver([alpha], { ...alpha, providerID: "unapproved" }).modelResolver.resolve())
      .rejects.toMatchObject({ code: "MODEL_PROVIDER_NOT_AUTHORIZED" });
  });

  it("lee de nuevo el catálogo y no expone detalles de conexión o timeout", async () => {
    const { client, modelResolver } = resolver([alpha]);
    expect((await modelResolver.catalog()).models).toHaveLength(1);
    client.list.mockResolvedValueOnce({ location, data: [beta] });
    await expect(modelResolver.resolve("openai/fixture-alpha")).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE" });
    for (const name of ["TypeError", "TimeoutError"]) {
      client.list.mockRejectedValueOnce(Object.assign(new Error("detalle interno"), { name }));
      await expect(modelResolver.resolve()).rejects.toThrow("MODEL_CATALOG_UNAVAILABLE");
    }
  });

  it.each([401, 429])("conserva estado %s y plazo sin copiar el error interno", async (status) => {
    const { client, modelResolver } = resolver();
    client.list.mockRejectedValueOnce({ status, retryAfterMs: 15_000, detail: "detalle interno" });
    await expect(modelResolver.resolve()).rejects.toMatchObject({
      code: "MODEL_CATALOG_UNAVAILABLE", status, retryAfterMs: 15_000,
    });
  });
});
