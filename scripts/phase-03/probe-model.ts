import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.ts";

const root = resolve(import.meta.dirname, "../..");
const directory = resolve(root, "sandbox/analyzer-runtime");
const promptRequested = process.argv.includes("--prompt");
if (promptRequested && process.env.MAP_REAL_ANALYZER_PROBE !== "1") {
  throw new Error("Se requiere autorización explícita del probe");
}
const artifacts = resolve(root, "artifacts");
if (promptRequested) {
  await mkdir(artifacts, { recursive: true });
  await writeFile(resolve(artifacts, "phase-03-3-minimal-prompt.json"),
    '{"status":"RESERVED","maximumOwnPrompts":1}\n', { flag: "wx" });
}
const engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
const catalog = await engine.modelCatalog(directory);
const artifact = (suffix: string, data: unknown) => writeFile(
  resolve(artifacts, `phase-03-3-${suffix}.json`), `${JSON.stringify(data, null, 2)}\n`,
);
let selection;
try {
  selection = await engine.resolveModel(directory);
} finally {
  const report = { ...(await engine.health()), ...catalog, selection: selection ?? null };
  if (!promptRequested) {
    console.log(JSON.stringify(report, null, 2));
    await engine.close();
  }
}
if (promptRequested) {
  await artifact("model-resolution", { ...(await engine.health()), ...catalog, selection });
  const start = Date.now();
  let sessionId: string | null = null;
  let requests = 0;
  let status = "FAILED";
  let effectiveModel = null;
  let errorStatus: number | null = null;
  let validResponse = false;
  try {
    sessionId = (await engine.createSession(directory, "Fase 03.3: verificación mínima", "project-analyst", selection.model)).id;
    requests++;
    const result = await engine.prompt(sessionId,
      "Responde únicamente OPENCODE_ANALYZER_OK. No utilices herramientas ni modifiques archivos.",
      AbortSignal.timeout(35_000));
    effectiveModel = result.model ?? null;
    validResponse = result.text.trim() === "OPENCODE_ANALYZER_OK";
    if (validResponse && effectiveModel?.providerID === selection.model.providerID && effectiveModel.id === selection.model.id) {
      status = "COMPLETED";
    }
  } catch (error) {
    if (typeof error === "object" && error !== null && "status" in error && typeof error.status === "number") {
      errorStatus = error.status;
    }
    if (errorStatus === 401 || errorStatus === 429) status = "BLOCKED";
    if (sessionId !== null && status !== "BLOCKED") {
      const ownSession = sessionId;
      await Promise.race([engine.interrupt(ownSession).catch(() => undefined), new Promise((done) => setTimeout(done, 2_000))]);
    }
    console.error(error instanceof Error ? error.name : "Error", errorStatus ?? "");
  } finally {
    await artifact("minimal-prompt", { status, sessionId, requests, selection, effectiveModel, validResponse, errorStatus,
      durationMs: Date.now() - start, observedRetries: sessionId === null ? null : await engine.observedRetries(sessionId) });
    await engine.close();
    if (status !== "COMPLETED") process.exitCode = 1;
  }
}
