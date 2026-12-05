import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.ts";

if (process.env.MAP_REAL_ANALYZER_PROBE !== "1" || !process.argv.includes("--confirm")) {
  throw new Error("Requiere proveedor disponible y consentimiento: MAP_REAL_ANALYZER_PROBE=1 y --confirm");
}

const root = resolve(import.meta.dirname, "../..");
const engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
const controller = new AbortController();
const deadline = AbortSignal.timeout(15_000);
let sessionId: string | null = null;
let requests = 0;
const events: string[] = [];
let status = "FAILED";
try {
  sessionId = (await engine.createSession(resolve(root, "sandbox/analyzer-runtime"),
    "Verificación de interrupción Fase 03.1", "project-analyst")).id;
  let outcome: "pending" | "finished" | "blocked" | "failed" = "pending";
  requests++;
  const prompt = engine.prompt(sessionId,
    "Redacta una descripción de un catálogo ficticio de libros en varios párrafos. No uses herramientas.",
    AbortSignal.any([deadline, controller.signal]),
  ).then(() => { outcome = "finished"; }, (error: unknown) => {
    outcome = typeof error === "object" && error !== null && "status" in error
      && (error.status === 401 || error.status === 429) ? "blocked" : "failed";
  });
  while (outcome === "pending" && !deadline.aborted) {
    if (await engine.isActive(sessionId, deadline)) {
      events.push("session.active");
      const sent = await engine.interrupt(sessionId);
      if (!sent.interrupted) break;
      events.push("session.interruption_sent");
      while (await engine.isActive(sessionId, deadline)) await delay(100, undefined, { signal: deadline });
      events.push("session.inactive");
      break;
    }
    await delay(100, undefined, { signal: deadline });
  }
  await prompt;
  status = (outcome as string) === "blocked" ? "BLOCKED"
    : events.includes("session.inactive") && (outcome as string) !== "finished" ? "CONFIRMED" : "NOT_CONFIRMED";
} catch {
  status = "NOT_CONFIRMED";
} finally {
  controller.abort();
  if (sessionId !== null && !events.includes("session.inactive")) {
    const owned = sessionId;
    const cleanup = AbortSignal.timeout(2_000);
    if (await engine.isActive(owned, cleanup).catch(() => false)) {
      await Promise.race([engine.interrupt(owned).catch(() => undefined), delay(2_000)]);
    }
  }
  await engine.close();
  await mkdir(resolve(root, "artifacts"), { recursive: true });
  await writeFile(resolve(root, "artifacts/phase-03-1-cancellation-evidence.json"),
    `${JSON.stringify({ kind: "REAL_PROBE", status, sessionId, requests, events }, null, 2)}\n`);
  if (status !== "CONFIRMED") process.exitCode = 1;
}
