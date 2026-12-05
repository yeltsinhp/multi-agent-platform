export interface ModelRef {
  providerID: string;
  id: string;
}

interface CatalogModel extends ModelRef {
  name: string;
  enabled: boolean;
  deprecated: boolean;
}

export interface ModelSelection {
  requested: string | null;
  model: ModelRef;
  name: string;
  source: "OPENCODE_MODEL" | "OPENCODE_DEFAULT";
  resolvedAt: string;
}

export class ModelResolutionError extends Error {
  constructor(readonly code: "MODEL_CATALOG_UNAVAILABLE" | "MODEL_INVALID" | "MODEL_UNAVAILABLE"
    | "MODEL_DEFAULT_UNAVAILABLE" | "MODEL_PROVIDER_NOT_AUTHORIZED") {
    super(code);
  }
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ModelResolutionError("MODEL_CATALOG_UNAVAILABLE");
  }
  return value as Record<string, unknown>;
}

function catalogModel(value: unknown): CatalogModel {
  const item = object(value);
  if (typeof item.providerID !== "string" || typeof item.id !== "string"
    || typeof item.name !== "string" || typeof item.enabled !== "boolean") {
    throw new ModelResolutionError("MODEL_CATALOG_UNAVAILABLE");
  }
  return { providerID: item.providerID, id: item.id, name: item.name, enabled: item.enabled,
    deprecated: item.status === "deprecated" };
}

function unwrap(value: unknown): unknown {
  return typeof value === "object" && value !== null && "location" in value && "data" in value
    ? value.data : value;
}

interface CatalogClient {
  list(input: { location: { directory: string } }, options: { signal: AbortSignal }): Promise<unknown>;
  default(input: { location: { directory: string } }, options: { signal: AbortSignal }): Promise<unknown>;
}

export class ModelResolver {
  constructor(private readonly client: CatalogClient, private readonly directory: string) {}

  async catalog(includeDefault = true) {
    const location = { directory: this.directory };
    const options = { signal: AbortSignal.timeout(5_000) };
    try {
      const [rawList, rawFallback] = await Promise.all([
        this.client.list({ location }, options),
        includeDefault ? this.client.default({ location }, options) : null,
      ]);
      const list = unwrap(rawList);
      const fallback = unwrap(rawFallback);
      if (!Array.isArray(list)) throw new ModelResolutionError("MODEL_CATALOG_UNAVAILABLE");
      const models = list.map(catalogModel);
      const defaultModel = fallback === null ? null : catalogModel(fallback);
      return { models, defaultModel, updatedAt: new Date().toISOString() };
    } catch (error) {
      const failure = new ModelResolutionError("MODEL_CATALOG_UNAVAILABLE");
      if (typeof error === "object" && error !== null && "status" in error
        && (error.status === 401 || error.status === 429)) {
        const retryAfterMs = "retryAfterMs" in error && typeof error.retryAfterMs === "number"
          && Number.isFinite(error.retryAfterMs) && error.retryAfterMs > 0 ? error.retryAfterMs : undefined;
        throw Object.assign(failure, { status: error.status, retryAfterMs });
      }
      throw failure;
    }
  }

  async resolve(explicit?: string): Promise<ModelSelection> {
    const requested = explicit?.trim() || null;
    const parts = requested === null ? null : /^([\w.-]+)\/([\w./:-]+)$/u.exec(requested);
    if (requested !== null && parts === null) throw new ModelResolutionError("MODEL_INVALID");
    if (parts !== null && parts[1] !== "openai") throw new ModelResolutionError("MODEL_PROVIDER_NOT_AUTHORIZED");
    const { models, defaultModel, updatedAt } = await this.catalog(requested === null);
    return this.#select({ models, defaultModel, updatedAt }, requested, parts);
  }

  select(catalog: Awaited<ReturnType<ModelResolver["catalog"]>>, explicit?: string): ModelSelection | null {
    const requested = explicit?.trim() || null;
    const parts = requested === null ? null : /^([\w.-]+)\/([\w./:-]+)$/u.exec(requested);
    if (requested && (!parts || parts[1] !== "openai")) return null;
    try { return this.#select(catalog, requested, parts); } catch { return null; }
  }

  #select({ models, defaultModel, updatedAt }: Awaited<ReturnType<ModelResolver["catalog"]>>,
    requested: string | null, parts: RegExpExecArray | null): ModelSelection {
    const target = parts === null ? defaultModel : { providerID: parts[1], id: parts[2] };
    if (target === null) throw new ModelResolutionError("MODEL_DEFAULT_UNAVAILABLE");
    if (target.providerID !== "openai") throw new ModelResolutionError("MODEL_PROVIDER_NOT_AUTHORIZED");
    const matches = models.filter((item) => item.providerID === target.providerID && item.id === target.id);
    const chosen = matches[0];
    if (matches.length !== 1 || chosen === undefined || !chosen.enabled || chosen.deprecated) {
      throw new ModelResolutionError("MODEL_UNAVAILABLE");
    }
    return { requested, model: { providerID: chosen.providerID, id: chosen.id }, name: chosen.name,
      source: requested === null ? "OPENCODE_DEFAULT" : "OPENCODE_MODEL", resolvedAt: updatedAt };
  }
}
