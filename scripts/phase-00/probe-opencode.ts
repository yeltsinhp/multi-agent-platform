import { resolve } from "node:path";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.js";

const timeoutMs = Number(process.env.PHASE_00_TIMEOUT_MS ?? 120_000);
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(new Error("Timeout de la prueba")), timeoutMs);

try {
  const engine = await OpenCodeAdapter.connect();
  console.log("health", await engine.health());
  for (const name of ["monolith-demo", "rest-api-demo", "frontend-demo"]) {
    const directory = resolve("sandbox", name);
    const session = await engine.createSession(directory, `phase-00-${name}`, "phase-00-orchestrator");
    const result = await engine.prompt(
      session.id,
      "Lee PROJECT_ID.txt y responde únicamente con el identificador. No accedas fuera del proyecto.",
      controller.signal,
    );
    console.log(JSON.stringify({ project: name, sessionId: session.id, directory, result: result.text }));
  }
  const delegated = await engine.createSession(
    resolve("sandbox", "monolith-demo"),
    "phase-00-delegation",
    "phase-00-orchestrator",
  );
  const delegatedResult = await engine.prompt(
    delegated.id,
    "Invoca al subagente phase-00-analyst para identificar PROJECT_ID.txt y luego al subagente phase-00-verifier para comprobar que sea MONOLITH-DEMO. Devuelve el veredicto y los identificadores o evidencia de las sesiones hijas.",
    controller.signal,
  );
  console.log(JSON.stringify({ delegationSessionId: delegated.id, result: delegatedResult.text }));
  await engine.close();
} finally {
  clearTimeout(timer);
}
