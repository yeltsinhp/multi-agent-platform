import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.js";

const timeoutMs = Number(process.env.PHASE_00_TIMEOUT_MS ?? 120_000);
const engine = await OpenCodeAdapter.connect();
const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
const specs = ["monolith-demo", "rest-api-demo"].map((name) => ({ name, directory: resolve("sandbox", name) }));
const sessions = await Promise.all(specs.map((spec) =>
  engine.createSession(spec.directory, `phase-00-parallel-${spec.name}`, "phase-00-orchestrator")));
const records = sessions.map((session, index) => ({
  executionId: `parallel-${index + 1}`, sessionId: session.id,
  directory: specs[index]?.directory ?? "", start: "", end: "", state: "PENDING", result: "", error: "",
}));
const activeSamples: Array<{ at: string; ids: string[] }> = [];
let sampling = true;
const sample = async (): Promise<void> => {
  while (sampling) {
    const active = await client.session.active();
    const ids = Object.keys(active).filter((id) => sessions.some((session) => session.id === id));
    activeSamples.push({ at: new Date().toISOString(), ids });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
};
const sampler = sample();
await Promise.all(records.map(async (record) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  record.start = new Date().toISOString();
  record.state = "RUNNING";
  try {
    const response = await engine.prompt(
      record.sessionId,
      "Lee PROJECT_ID.txt y responde solo con el identificador del proyecto.",
      controller.signal,
    );
    record.result = response.text;
    record.state = "COMPLETED";
  } catch (error) {
    record.error = error instanceof Error ? error.message : String(error);
    record.state = controller.signal.aborted ? "CANCELLED" : "FAILED";
    if (controller.signal.aborted) await engine.interrupt(record.sessionId);
  } finally {
    record.end = new Date().toISOString();
    clearTimeout(timer);
  }
}));
sampling = false;
await sampler;
const evidence = {
  generatedAt: new Date().toISOString(),
  records,
  simultaneousActiveSample: activeSamples.find((entry) => entry.ids.length === 2) ?? null,
  activeSamples,
};
await mkdir(resolve("artifacts"), { recursive: true });
await writeFile(resolve("artifacts", "parallel-evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify(evidence, null, 2));
