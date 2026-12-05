import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

if (process.env.MAP_REAL_ANALYZER_PROBE !== "1" || !process.argv.includes("--confirm")) {
  throw new Error("Requiere proveedor disponible y consentimiento: MAP_REAL_ANALYZER_PROBE=1 y --confirm");
}

const root = resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const vitest = resolve(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const phase33 = process.argv.includes("--phase-03-3");
const artifacts = resolve(root, "artifacts");
const phaseArtifact = (label: string) => resolve(artifacts, `phase-03-3-${label}.json`);
const fixtures = [
  ["rest-api", "analyzer-fixture-a"],
  ["frontend", "analyzer-fixture-b"],
  ["cancellation", "cancellation"],
] as const;
await mkdir(artifacts, { recursive: true });
if (phase33) {
  const minimum = JSON.parse(await readFile(phaseArtifact("minimal-prompt"), "utf8")) as {
    status: string; requests: number; selection: { requested: string | null };
  };
  if (minimum.status !== "COMPLETED" || minimum.requests !== 1 || !minimum.selection.requested
    || minimum.selection.requested !== process.env.OPENCODE_MODEL?.trim()) {
    throw new Error("Falta un diagnóstico real aprobado para este modelo");
  }
  for (const label of [...fixtures.map(([, label]) => label), "architecture-comparison"]) {
    const existing = statSync(phaseArtifact(label), { throwIfNoEntry: false });
    if (existing !== undefined) throw new Error(`Ya existe evidencia de Fase 03.3: ${label}`);
  }
  // Si se pierde el proceso, la reserva permanece y no se repite un gasto incierto.
  await writeFile(phaseArtifact("prompt-budget"), '{"status":"RESERVED","maximumOwnPrompts":12}\n', { flag: "wx" });
}
const results = [];
let stopped = false;
for (const [fixture, label] of phase33 ? fixtures : fixtures.slice(0, 2)) {
  const output = phaseArtifact(label);
  if (stopped) {
    await writeFile(output,
      `${JSON.stringify({ fixture, status: "NOT_RUN", reason: "Se detuvo la secuencia tras un fallo anterior", requests: 0 }, null, 2)}\n`,
      { flag: "wx" });
    continue;
  }
  const run = spawnSync(process.execPath, [
    vitest, "run", "tests/integration/project-analyzer-worker.test.ts", "-t", "probe real",
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: 275_000,
    env: { ...process.env, MAP_ANALYZER_PROBE_FIXTURE: fixture,
      MAP_ANALYZER_EVIDENCE_FILE: phase33 ? output : undefined },
  });
  const evidence = run.stdout?.split(/\r?\n/u).find((line) => line.startsWith("ANALYZER_EVIDENCE "));
  const raw = phase33
    ? await readFile(output, "utf8").catch(() => undefined)
    : evidence?.slice("ANALYZER_EVIDENCE ".length);
  const result = raw === undefined
    ? { fixture, status: "NO_EVIDENCE", exitCode: run.status }
    : JSON.parse(raw) as {
      status: string; fixture: string; requests?: number; retryEventsBySession?: unknown;
    };
  results.push(result);
  if (phase33 && raw === undefined) await writeFile(output,
    `${JSON.stringify(result, null, 2)}\n`, { flag: "wx" });
  console.log(`${fixture}: ${result.status}; invocaciones: ${"requests" in result ? result.requests : "desconocidas"}`);
  if (run.status !== 0 || (phase33 && result.status !== (fixture === "cancellation" ? "CANCELLED" : "COMPLETED"))) {
    process.exitCode = 1;
    if (!phase33) break;
    stopped = true;
  }
}
if (phase33) {
  const reports = results.slice(0, 2);
  await writeFile(phaseArtifact("architecture-comparison"),
    `${JSON.stringify({ status: reports.length === 2 && reports.every(({ status }) => status === "COMPLETED")
      ? "REPORTS_AVAILABLE" : "BLOCKED", reports }, null, 2)}\n`);
  const counts = results.map((result) => "requests" in result ? result.requests : undefined);
  await writeFile(phaseArtifact("prompt-budget"),
    `${JSON.stringify({ maximumOwnPrompts: 12, diagnostic: 1, ownPrompts: counts.every((count) => count !== undefined)
      ? 1 + counts.reduce<number>((sum, count) => sum + (count ?? 0), 0) : null,
    runs: results.map(({ status, fixture, ...details }) => ({ status, fixture,
      requests: "requests" in details ? details.requests : null,
      retryEventsBySession: "retryEventsBySession" in details ? details.retryEventsBySession : null })),
    limitation: "El log de sesiones no garantiza visibilidad de todos los intentos internos." }, null, 2)}\n`);
} else {
  await writeFile(resolve(artifacts, "phase-03-1-analyzer-evidence.json"),
    `${JSON.stringify({ kind: "REAL_PROBE", results }, null, 2)}\n`);
  await writeFile(resolve(artifacts, "phase-03-1-architecture-comparison.json"),
    `${JSON.stringify({ status: results.length === 2 && results.every(({ status }) => status === "COMPLETED")
      ? "PENDING_HUMAN_REVIEW" : "BLOCKED", fixtures: results }, null, 2)}\n`);
}
