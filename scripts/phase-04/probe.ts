import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "dotenv";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { OpenCodeAdapter, type ExecutionEngine } from "@multi-agent-platform/opencode-adapter";
import { setupEcosystem } from "../../tests/fixtures/ecosystem.js";

const root = resolve(import.meta.dirname, "../..");
config({ path: resolve(root, ".env"), override: false, quiet: true });
if (!process.argv.includes("--confirm") || process.env.MAP_REAL_ECOSYSTEM_PROBE !== "1") {
  throw new Error("Se requiere autorización explícita del probe");
}
const directory = resolve(root, "artifacts");
const budgetPath = resolve(directory, "phase-04-prompt-budget.json");
const database = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
await mkdir(directory, { recursive: true });
const read = async (file: string) => JSON.parse(await readFile(resolve(directory, `phase-04-${file}.json`), "utf8"));
const retrying = process.argv.includes("--retry-incomplete");
let previous: { ownPrompts: number; stoppedBy: string | null; status: string } | undefined;
const history = new Map<string, unknown>();
if (retrying) {
  previous = await read("prompt-budget");
  if (!previous || previous.status !== "PARTIAL" || previous.stoppedBy || !Number.isInteger(previous.ownPrompts)
    || previous.ownPrompts < 0 || previous.ownPrompts > 7) throw new Error("La corrida anterior no admite una corrección acotada");
  await mkdir(resolve(directory, ".phase-04-retry-lock"));
  for (const label of ["ecosystem-a-evidence", "ecosystem-b-evidence", "impact-evidence", "dependency-verification", "worker-evidence", "prompt-budget"]) {
    history.set(label, await read(label));
  }
} else {
  await writeFile(budgetPath, '{"status":"RESERVED","maximumOwnPrompts":12}\n', { flag: "wx" });
}
const save = (file: string, value: object) => writeFile(resolve(directory, `phase-04-${file}.json`),
  `${JSON.stringify(history.has(file) ? { ...value, previousAttempt: history.get(file) } : value, null, 2)}\n`);
const budget = { status: "RUNNING", maximumOwnPrompts: 12, ownPrompts: 0, observedRetryEvents: 0,
  maximumConcurrent: 1, stoppedBy: null as string | null, sessionsWithRetryEvidence: 0,
  limitation: "Se contabilizan llamadas propias y eventos observados; los reintentos internos no observables no se pueden contar." };
const fixtureList: Awaited<ReturnType<typeof setupEcosystem>>[] = [];
const verifications: { scenario: string; result: unknown; events: unknown }[] = [];
const worker: { scenario: string; id: string; status: string; leaseReleased: boolean; promptReservations: number }[] = [];
let adapter: OpenCodeAdapter | undefined;
let impactSaved = false;
const saved = new Set<string>();
try {
  adapter = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
  const client = adapter;
  budget.ownPrompts = previous?.ownPrompts ?? 0;
  if (retrying) {
    for (const label of ["ecosystem-a-evidence", "ecosystem-b-evidence"]) {
      const attempt = history.get(label) as { events: { type: string; sessionId?: string }[] };
      const retries: Record<string, number | null> = {};
      for (const event of attempt.events.filter(({ type }) => type === "model.requested")) {
        if (!event.sessionId) continue;
        if (await client.isActive(event.sessionId, AbortSignal.timeout(2_000))) {
          throw new Error("Una sesión previa sigue activa; no se envían más prompts");
        }
        const count = await client.observedRetries(event.sessionId);
        retries[event.sessionId] = count;
        budget.observedRetryEvents += count ?? 0;
        if (count !== null) budget.sessionsWithRetryEvidence++;
      }
      history.set(label, { ...attempt, retries });
    }
  }
  const engine: ExecutionEngine = {
    health: () => client.health(), createSession: (...args) => client.createSession(...args),
    resolveModel: (...args) => client.resolveModel(...args), interrupt: (...args) => client.interrupt(...args),
    isActive: (...args) => client.isActive(...args), close: () => client.close(),
    async prompt(...args) {
      if (budget.stoppedBy || budget.ownPrompts >= budget.maximumOwnPrompts) throw new Error("MODEL_REQUEST_LIMIT");
      budget.ownPrompts++;
      await save("prompt-budget", budget);
      try {
        const result = await client.prompt(...args);
        const count = await client.observedRetries(result.sessionId);
        if (count === null) return result;
        budget.observedRetryEvents += count;
        budget.sessionsWithRetryEvidence++;
        return { ...result, observedRetries: count };
      } catch (error) {
        const status = (error as { status?: unknown })?.status;
        if (status === 401 || status === 429) budget.stoppedBy = String(status);
        throw error;
      }
    },
  };
  let ecosystemA: (typeof fixtureList)[number] | undefined;
  for (const scenario of ["a", "b"] as const) {
    if (budget.stoppedBy) break;
    const fixture = await setupEcosystem(database, scenario);
    fixtureList.push(fixture);
    await fixture.runReports();
    await fixture.mutate({ action: "analyze", data: { kind: "GRAPH", mode: "INTELLIGENT", scope: "EXPANDED", consent: true } });
    const analysis = await fixture.run(engine, 2);
    const detail = await fixture.detail();
    worker.push({ scenario, id: analysis.id, status: analysis.status, leaseReleased: analysis.leaseToken === null,
      promptReservations: analysis.modelRequestCount });
    await save(`ecosystem-${scenario}-evidence`, {
      status: analysis.status, analysisId: analysis.id, errorCode: analysis.errorCode, graphVersion: analysis.graphVersion,
      snapshot: analysis.snapshot, result: analysis.result, persistedRelations: detail.snapshot.edges,
      events: analysis.events, checkpoint: analysis.checkpoint,
    });
    saved.add(scenario);
    verifications.push({ scenario, result: analysis.result, events: analysis.events });
    if (/^(?:OPENCODE_AUTH|OPENCODE_RATE_LIMIT|OPENCODE_USAGE_LIMIT)$/u.test(analysis.errorCode ?? "")) {
      budget.stoppedBy ??= analysis.errorCode;
    }
    if (scenario === "a" && analysis.status === "COMPLETED") ecosystemA = fixture;
  }
  if (!budget.stoppedBy && ecosystemA) {
    const detail = await ecosystemA.detail();
    const target = detail.snapshot.nodes.find(({ name }) => name === "Adaptador de inventario")!;
    const declaration = [...detail.snapshot.edges];
    // El probe de impacto usa alcance ampliado; la aprobación técnica no sustituye revisión humana.
    if (declaration.length < 3) throw new Error("El ecosistema A no tiene la cadena sintética suficiente para el probe de impacto");
    await ecosystemA.mutate({ action: "analyze", data: { kind: "IMPACT", mode: "INTELLIGENT", scope: "EXPANDED",
      targets: [target.id], change: "Renombrar el campo available de Availability en GET /availability.", consent: true } });
    const impact = await ecosystemA.run(engine, 1);
    worker.push({ scenario: "impact", id: impact.id, status: impact.status, leaseReleased: impact.leaseToken === null,
      promptReservations: impact.modelRequestCount });
    await save("impact-evidence", { status: impact.status, analysisId: impact.id, result: impact.result,
      errorCode: impact.errorCode, snapshot: impact.snapshot, events: impact.events });
    impactSaved = true;
  }
  budget.status = worker.length === 3 && worker.every(({ status }) => status === "COMPLETED") ? "COMPLETED" : "PARTIAL";
} catch (error) {
  budget.status = "PARTIAL";
  console.error(error instanceof Error ? error.message : "Error del probe sintético");
  process.exitCode = 1;
} finally {
  for (const scenario of ["a", "b"]) if (!saved.has(scenario)) {
    await save(`ecosystem-${scenario}-evidence`, { status: "NOT_EXECUTED", reason: budget.stoppedBy ?? "Falló una precondición del probe" });
  }
  if (!impactSaved) await save("impact-evidence", { status: "NOT_EXECUTED", reason: budget.stoppedBy ?? "Cadena A no disponible" });
  await save("dependency-verification", { kind: "REAL_PROBE", verifications });
  await save("worker-evidence", { kind: "REAL_PROBE", runs: worker });
  await save("prompt-budget", budget);
  for (const fixture of fixtureList.reverse()) await fixture.cleanup();
  await adapter?.close();
  await database.$disconnect();
  console.log(JSON.stringify({ budget, runs: worker }));
}
