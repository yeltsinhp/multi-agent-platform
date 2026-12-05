import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import {
  FileExecutionStore,
  type PersistedExecution,
} from "../../packages/core/src/execution.js";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.js";

const runId = `recovery-${new Date().toISOString().replaceAll(/[:.]/g, "-")}`;
const projectDirectory = resolve("sandbox", "rest-api-demo");
const runDirectory = resolve(projectDirectory, ".phase-00-runs", runId);
const statePath = resolve(runDirectory, "state.json");
const events: Array<{ at: string; type: string; detail?: string }> = [];
const now = (): string => new Date().toISOString();
const event = (type: string, detail?: string): void => {
  events.push({ at: now(), type, ...(detail === undefined ? {} : { detail }) });
};

await mkdir(runDirectory, { recursive: true });
await mkdir(resolve("artifacts"), { recursive: true });
await writeFile(resolve(runDirectory, "objective.md"), "Identificar REST-API-DEMO desde PROJECT_ID.txt.\n");

let store: FileExecutionStore | undefined = new FileExecutionStore(statePath);
let execution: PersistedExecution = {
  id: runId,
  state: "PENDING",
  updatedAt: now(),
  attempt: 1,
  objective: "Identificar REST-API-DEMO desde PROJECT_ID.txt",
  checkpoint: "Objetivo persistido; generación todavía no iniciada",
  completedWork: ["objetivo persistido"],
  pendingWork: ["leer PROJECT_ID.txt", "verificar identificador"],
};
await store.save(execution);
event("execution.pending.persisted");

let engine: OpenCodeAdapter | undefined = await OpenCodeAdapter.connect();
const original = await engine.createSession(projectDirectory, `${runId}-original`, "phase-00-orchestrator");
execution = {
  ...execution,
  state: "RUNNING",
  updatedAt: now(),
  checkpoint: "Sesión creada y generación iniciada",
  originalSessionId: original.id,
};
await store.save(execution);
event("execution.running", original.id);

const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
await client.session.prompt({
  sessionID: original.id,
  text: "Lee PROJECT_ID.txt y realiza un análisis detallado de cada segmento antes de responder. No modifiques archivos.",
});
let activeBefore = false;
for (let attempt = 0; attempt < 40 && !activeBefore; attempt += 1) {
  activeBefore = Object.hasOwn(await client.session.active(), original.id);
  if (!activeBefore) await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
}
if (!activeBefore) throw new Error("La sesión original finalizó antes de poder interrumpirse");
const interruption = await engine.interrupt(original.id);
let activeAfter = true;
for (let attempt = 0; attempt < 40 && activeAfter; attempt += 1) {
  activeAfter = Object.hasOwn(await client.session.active(), original.id);
  if (activeAfter) await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
}
event("execution.interrupted", JSON.stringify(interruption));
execution = {
  ...execution,
  state: interruption.interrupted && !activeAfter ? "CANCELLED" : "FAILED",
  updatedAt: now(),
  checkpoint: "Generación original interrumpida; objetivo preservado; identificación pendiente",
};
await store.save(execution);

// Simula la pérdida del coordinador sin detener el servicio compartido.
store = undefined;
engine = undefined;
event("coordinator.disposed");

const recoveredStore = new FileExecutionStore(statePath);
const recovered = await recoveredStore.load();
event("execution.loaded.from.checkpoint", recovered.checkpoint);
const recoveredEngine = await OpenCodeAdapter.connect();
const recoveredSession = await recoveredEngine.createSession(
  projectDirectory,
  `${runId}-recovered`,
  "phase-00-orchestrator",
);
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(new Error("Timeout de recuperación")), 120_000);
let response: string;
try {
  response = (await recoveredEngine.prompt(
    recoveredSession.id,
    [
      "Recupera esta tarea desde el checkpoint: el objetivo ya fue persistido y falta leer PROJECT_ID.txt.",
      "Lee el archivo y responde solo con el identificador. No repitas la persistencia ni modifiques archivos.",
    ].join(" "),
    controller.signal,
  )).text;
} finally {
  clearTimeout(timer);
}
const completed = response.trim() === "REST-API-DEMO";
const finalExecution: PersistedExecution = {
  ...recovered,
  state: completed ? "COMPLETED" : "FAILED",
  updatedAt: now(),
  attempt: 2,
  checkpoint: completed ? "Identificador verificado" : "Respuesta recuperada no válida",
  completedWork: [...recovered.completedWork, ...(completed ? ["leer PROJECT_ID.txt", "verificar identificador"] : [])],
  pendingWork: completed ? [] : recovered.pendingWork,
  recoveredSessionId: recoveredSession.id,
};
await recoveredStore.save(finalExecution);
event("execution.recovered", recoveredSession.id);
const evidence = {
  runId,
  originalSessionId: original.id,
  recoveredSessionId: recoveredSession.id,
  stateBeforeInterruption: "RUNNING",
  stateAfterInterruption: execution.state,
  finalState: finalExecution.state,
  checkpoint: recovered.checkpoint,
  interruption: { activeBefore, response: interruption, activeAfter },
  recoveryMethod: "Recuperación de tarea mediante nueva sesión y contexto reconstruido desde checkpoint",
  completedWork: finalExecution.completedWork,
  pendingWork: finalExecution.pendingWork,
  result: response,
  events,
  limitations: ["No reanuda la generación interna; recupera trabajo pendiente a nivel del orquestador."],
};
await writeFile(resolve(runDirectory, "events.json"), `${JSON.stringify(events, null, 2)}\n`);
await writeFile(resolve(runDirectory, "result.json"), `${JSON.stringify(evidence, null, 2)}\n`);
await writeFile(resolve("artifacts", "recovery-evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify(evidence, null, 2));
if (!completed || !interruption.interrupted || activeAfter) process.exitCode = 1;
