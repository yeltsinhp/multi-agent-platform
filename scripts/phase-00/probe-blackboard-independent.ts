import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.js";

const runId = `blackboard-${new Date().toISOString().replaceAll(/[:.]/g, "-")}`;
const projectDirectory = resolve("sandbox", "monolith-demo");
const runDirectory = resolve(projectDirectory, ".phase-00-runs", runId);
const artifactsDirectory = resolve("artifacts");
const events: Array<{ at: string; type: string; sessionId?: string }> = [];
const now = (): string => new Date().toISOString();
const emit = (type: string, sessionId?: string): void => {
  events.push({ at: now(), type, ...(sessionId === undefined ? {} : { sessionId }) });
};
const persistEvents = async (): Promise<void> => {
  await writeFile(
    resolve(runDirectory, "events", "events.jsonl"),
    `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
    "utf8",
  );
};

await mkdir(resolve(runDirectory, "events"), { recursive: true });
await mkdir(artifactsDirectory, { recursive: true });
await writeFile(resolve(runDirectory, "objective.md"), [
  "# Objetivo",
  "Identificar exactamente el proyecto ficticio leyendo PROJECT_ID.txt.",
  "",
].join("\n"), "utf8");
await writeFile(resolve(runDirectory, "criteria.json"), `${JSON.stringify({
  criteria: [
    "El identificador debe ser MONOLITH-DEMO.",
    "Los hallazgos deben mencionar PROJECT_ID.txt como evidencia.",
  ],
  maximumRounds: 2,
}, null, 2)}\n`, "utf8");
await writeFile(resolve(runDirectory, "state.json"), `${JSON.stringify({
  runId, state: "RUNNING", round: 1, updatedAt: now(),
}, null, 2)}\n`, "utf8");
emit("run.started");

const engine = await OpenCodeAdapter.connect();
const timeoutMs = Number(process.env.PHASE_00_TIMEOUT_MS ?? 120_000);
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(new Error("Timeout Blackboard independiente")), timeoutMs);

try {
  const analyst = await engine.createSession(
    projectDirectory,
    `${runId}-analyst`,
    "phase-00-analyst",
  );
  const verifier = await engine.createSession(
    projectDirectory,
    `${runId}-verifier`,
    "phase-00-verifier",
  );
  emit("analyst.session.created", analyst.id);
  emit("verifier.session.created", verifier.id);

  const incomplete = await engine.prompt(
    analyst.id,
    [
      `Lee .phase-00-runs/${runId}/objective.md y PROJECT_ID.txt.`,
      "Esta es una fixture controlada de rechazo: responde solo con el identificador,",
      "sin mencionar el archivo fuente. No modifiques archivos.",
    ].join(" "),
    controller.signal,
  );
  await writeFile(resolve(runDirectory, "findings.md"), `${incomplete.text}\n`, "utf8");
  emit("findings.persisted.by-orchestrator", analyst.id);

  const firstVerification = await engine.prompt(
    verifier.id,
    [
      `Lee .phase-00-runs/${runId}/objective.md, criteria.json y findings.md.`,
      "Contrasta los hallazgos con PROJECT_ID.txt. Responde RECHAZADO si falta cualquier criterio",
      "y explica la corrección; de lo contrario responde APROBADO. No modifiques archivos.",
    ].join(" "),
    controller.signal,
  );
  await writeFile(resolve(runDirectory, "verification.md"), `${firstVerification.text}\n`, "utf8");
  const rejected = /\bRECHAZADO\b/i.test(firstVerification.text);
  if (!rejected) throw new Error("El verificador no detectó la fixture incompleta");
  await writeFile(resolve(runDirectory, "correction-request.md"), `${firstVerification.text}\n`, "utf8");
  emit("verification.rejected", verifier.id);

  const corrected = await engine.prompt(
    analyst.id,
    [
      `Lee .phase-00-runs/${runId}/correction-request.md y PROJECT_ID.txt.`,
      "Corrige los hallazgos incluyendo el identificador exacto y el archivo que lo demuestra.",
      "No modifiques archivos.",
    ].join(" "),
    controller.signal,
  );
  await writeFile(resolve(runDirectory, "findings.md"), `${corrected.text}\n`, "utf8");
  emit("findings.corrected.by-orchestrator", analyst.id);

  const finalVerification = await engine.prompt(
    verifier.id,
    [
      `Vuelve a leer .phase-00-runs/${runId}/criteria.json y findings.md.`,
      "Contrasta contra PROJECT_ID.txt. Responde primero APROBADO o RECHAZADO y justifica brevemente.",
      "No modifiques archivos.",
    ].join(" "),
    controller.signal,
  );
  await writeFile(resolve(runDirectory, "verification.md"), `${finalVerification.text}\n`, "utf8");
  const approved = /\bAPROBADO\b/i.test(finalVerification.text)
    && !/\bRECHAZADO\b/i.test(finalVerification.text);
  emit(approved ? "verification.approved" : "verification.rejected", verifier.id);

  const evidence = {
    runId,
    analystSessionId: analyst.id,
    verifierSessionId: verifier.id,
    independentSessions: analyst.id !== verifier.id,
    projectDirectory,
    blackboardDirectory: runDirectory,
    files: [
      "objective.md", "criteria.json", "findings.md", "verification.md",
      "correction-request.md", "events/events.jsonl", "state.json", "result.json",
    ],
    persistenceMethod: "El orquestador persistió respuestas de sesiones con permisos de solo lectura",
    events,
    firstVerification: rejected ? "REJECTED" : "UNEXPECTED",
    finalVerification: approved ? "APPROVED" : "REJECTED",
    rounds: 2,
    finalState: approved ? "COMPLETED" : "FAILED",
    limitations: [
      "Los permisos de OpenCode no sustituyen aislamiento del sistema operativo.",
      "La escritura fue realizada por el orquestador, no por los agentes.",
    ],
  };
  await writeFile(resolve(runDirectory, "state.json"), `${JSON.stringify({
    runId, state: evidence.finalState, round: 2, updatedAt: now(),
  }, null, 2)}\n`, "utf8");
  await writeFile(resolve(runDirectory, "result.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  await persistEvents();
  await writeFile(
    resolve(artifactsDirectory, "blackboard-independent-evidence.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  console.log(JSON.stringify(evidence, null, 2));
  if (!approved) process.exitCode = 1;
} finally {
  clearTimeout(timer);
  await engine.close();
}
