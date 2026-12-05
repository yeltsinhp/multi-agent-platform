import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "dotenv";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { OpenCodeAdapter } from "@multi-agent-platform/opencode-adapter";
import { setupEcosystem } from "../../tests/fixtures/ecosystem.ts";
import { changeSpecialists } from "../../apps/web/lib/server/specialists.ts";
import { changeTask } from "../../apps/web/lib/server/collaboration.ts";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";
import { runCollaboration } from "../../apps/worker/src/collaboration-runner.ts";

const root = resolve(import.meta.dirname, "../..");
config({ path: resolve(root, ".env"), override: false, quiet: true });
if (!process.argv.includes("--confirm") || process.env.MAP_REAL_COLLABORATION_PROBE !== "1")
  throw new Error("Se requiere consentimiento explícito para el probe sintético");
const artifacts = resolve(root, "artifacts");
const artifact = (name: string) => resolve(artifacts, `phase-06-${name}.json`);
await mkdir(artifacts, { recursive: true });
const finalTurn = process.argv.includes("--final-sequential-review");
const resume = process.argv.includes("--resume-incomplete") || finalTurn;
const previous = resume ? JSON.parse(await readFile(artifact("prompt-budget"), "utf8")) : null;
if (resume) {
  if (previous.status !== "PARTIAL" || previous.stoppedBy || !Number.isInteger(previous.reservedPrompts)
    || previous.reservedPrompts < 0 || (finalTurn ? previous.reservedPrompts !== 7 : previous.reservedPrompts > 4))
    throw new Error("No se puede reservar una recuperación acotada");
  await mkdir(resolve(artifacts, finalTurn ? ".phase-06-final-review-lock" : ".phase-06-resume-lock"));
} else await writeFile(artifact("prompt-budget"), '{"status":"RESERVED","maximumOwnPrompts":8}\n', { flag: "wx" });
const save = (name: string, data: unknown) => writeFile(artifact(name), `${JSON.stringify(data, null, 2)}\n`);
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
const budget = { maximumOwnPrompts: 8, reservedPrompts: Number(previous?.reservedPrompts ?? 0), observedRetries: 0, retryLogs: 0,
  observedDelegations: 0, stoppedBy: null as string | null };
const reports: { label: string; status: string }[] = [];
let engine: OpenCodeAdapter | undefined;
try {
  if (await db.localMachine.count({ where: { providerPauseCode: { not: null } } })) throw new Error("ENGINE_PAUSED");
  if (resume) {
    engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
    for (const label of ["sequential-collaboration", "network-collaboration"]) {
      if (budget.stoppedBy) break;
      const old = JSON.parse(await readFile(artifact(label), "utf8"));
      const job = await db.collaborationExecution.findUniqueOrThrow({ where: { id: old.executionId } });
      if (job.status === "COMPLETED") {
        const turns = job.checkpoint as { retries: number | null }[];
        budget.retryLogs += turns.filter(({ retries }) => retries !== null).length;
        budget.observedRetries += turns.reduce((sum, item) => sum + (item.retries ?? 0), 0);
        reports.push({ label, status: job.status });
        continue;
      }
      if (finalTurn && (label !== "sequential-collaboration" || job.modelRequestCount !== 3 || old.checkpoint.length !== 2))
        throw new Error("FINAL_TURN_NOT_AUTHORIZED");
      if (job.status !== "BLOCKED" || job.activeSessionId || !["MODEL_UNAVAILABLE", "MODEL_CONTRACT_INVALID"].includes(job.errorCode ?? ""))
        throw new Error("RECOVERY_NOT_AUTHORIZED");
      const workerId = "phase-06-recovery";
      await db.collaborationExecution.update({ where: { id: job.id }, data: { status: "PENDING", errorCode: null, completedAt: null } });
      const claim = await claimNextWorkerAnalysis(workerId, db, job.machineId);
      if (!claim || !("kind" in claim) || claim.kind !== "COLLABORATION" || claim.id !== job.id) throw new Error("CLAIM_UNAVAILABLE");
      const heartbeat = setInterval(() => { void renewLease(claim, workerId, db).catch(() => undefined); }, 8000);
      try { await runCollaboration({ claim, machineId: job.machineId, engine, database: db }); }
      finally { clearInterval(heartbeat); }
      const final = await db.collaborationExecution.findUniqueOrThrow({ where: { id: job.id },
        include: { entries: { orderBy: { sequence: "asc" } } } });
      budget.reservedPrompts += final.modelRequestCount - job.modelRequestCount;
      const turns = final.checkpoint as { retries: number | null }[];
      budget.observedRetries += turns.reduce((sum, item) => sum + (item.retries ?? 0), 0);
      budget.retryLogs += turns.filter(({ retries }) => retries !== null).length;
      if (/^(?:PROVIDER_401|PROVIDER_429|ENGINE_PAUSED|INTERRUPTION_UNCONFIRMED)$/u.test(final.errorCode ?? "")) budget.stoppedBy = final.errorCode;
      await save(label, { ...old, status: final.status, errorCode: final.errorCode, checkpoint: final.checkpoint, entries: final.entries,
        promptReservations: final.modelRequestCount, leaseReleased: final.leaseToken === null, previousAttempt: old });
      reports.push({ label, status: final.status });
    }
  } else {
  const fixture = await setupEcosystem(db, "a");
  const { project, report } = await fixture.runReport("eco-a-core", "Contrato sintético de catálogo");
  const evidence = await db.projectAnalysisEvidence.findFirstOrThrow({
    where: { analysisId: report.id, relativePath: "integration-contracts.json" },
  });
  const observed = (report.report as { integrations: { file: string; observations: unknown[] }[] })
    .integrations.find(({ file }) => file === "integration-contracts.json")?.observations as
    { direction: string; contract: { operation: string; path: string; response: string; version: string } }[] | undefined;
  if (!observed?.some((entry) =>
    entry.direction === "PROVIDES" && entry.contract.operation === "GET" && entry.contract.path === "/books"
    && entry.contract.response === "BookList" && entry.contract.version === "v1")) throw new Error("FIXTURE_CONTRACT_CHANGED");
  const specialist = (body: unknown) => changeSpecialists(fixture.ownerId, fixture.workspaceId, body, db);
  const task = (body: unknown) => changeTask(fixture.ownerId, fixture.workspaceId, body, db);
  const assignments = [];
  for (const slug of ["catalog-analyst", "catalog-specialist", "catalog-verifier"]) {
    await specialist({ action: "create", slug, kind: "PRIMARY", projectId: project.id, content: {
      name: slug, description: "Probe de contrato sintético", instructions: "Evalúa únicamente el contrato sintético. Responde en JSON.",
    } });
    const definition = await db.specialistDefinition.findUniqueOrThrow({ where: { workspaceId_slug: { workspaceId: fixture.workspaceId, slug } },
      include: { versions: true } });
    await specialist({ action: "publish", definitionId: definition.id, versionId: definition.versions[0]!.id, reviewed: true });
    const version = await db.specialistVersion.findFirstOrThrow({ where: { definitionId: definition.id, published: true } });
    await specialist({ action: "assign", projectId: project.id, definitionId: definition.id, versionId: version.id, enabled: true });
    assignments.push(await db.specialistAssignment.findFirstOrThrow({ where: { definitionId: definition.id } }));
  }
  await specialist({ action: "manifest", projectId: project.id });
  const manifest = await db.teamManifest.findFirstOrThrow({ where: { projectId: project.id } });
  engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
  for (const [mode, label] of [["SEQUENTIAL", "sequential-collaboration"], ["NETWORK", "network-collaboration"]] as const) {
    if (budget.stoppedBy) break;
    const title = `Fase 06 ${mode}`;
    const objective = "Evaluar el impacto hipotético de cambiar un campo del contrato BookList.";
    const criteria = ["Fundamentar el riesgo para consumidores y no afirmar ejecución real."];
    await task({ action: "create", data: { title, objective, criteria, pattern: mode, projectIds: [project.id] } });
    const created = await db.collaborationTask.findFirstOrThrow({ where: { workspaceId: fixture.workspaceId, title }, include: { blackboard: true } });
    const participants = [];
    for (const [index, assignment] of assignments.entries()) {
      await task({ action: "participant", taskId: created.id, assignmentId: assignment.id, manifestId: manifest.id,
        role: index === 2 ? "VERIFIER" : "SPECIALIST" });
      participants.push(await db.collaborationParticipant.findFirstOrThrow({ where: { taskId: created.id, assignmentId: assignment.id } }));
    }
    await task({ action: "transition", taskId: created.id, status: "READY" });
    const snapshot = { participants: participants.map(({ id }) => id), mode, evidenceId: evidence.id,
      marker: `BB-${randomBytes(6).toString("hex")}`, objective, criteria };
    const job = await db.collaborationExecution.create({ data: { workspaceId: fixture.workspaceId, taskId: created.id,
      boardId: created.blackboard!.id, machineId: fixture.machineId, requestedById: fixture.ownerId,
      consentAt: new Date(), snapshot, snapshotDigest: digest(snapshot) } });
    const claim = await claimNextWorkerAnalysis(fixture.workerId, db, fixture.machineId);
    if (!claim || !("kind" in claim) || claim.kind !== "COLLABORATION" || claim.id !== job.id) throw new Error("CLAIM_UNAVAILABLE");
    const heartbeat = setInterval(() => { void renewLease(claim, fixture.workerId, db).catch(() => undefined); }, 8000);
    try { await runCollaboration({ claim, machineId: fixture.machineId, engine, database: db }); }
    finally { clearInterval(heartbeat); }
    const final = await db.collaborationExecution.findUniqueOrThrow({ where: { id: job.id }, include: { entries: { orderBy: { sequence: "asc" } } } });
    budget.reservedPrompts += final.modelRequestCount;
    const checkpoints = final.checkpoint as { retries: number | null }[];
    budget.observedRetries += checkpoints.reduce((sum, item) => sum + (item.retries ?? 0), 0);
    budget.retryLogs += checkpoints.filter(({ retries }) => retries !== null).length;
    if (/^(?:PROVIDER_401|PROVIDER_429|ENGINE_PAUSED|INTERRUPTION_UNCONFIRMED)$/u.test(final.errorCode ?? "")) budget.stoppedBy = final.errorCode;
    await save(label, { status: final.status, errorCode: final.errorCode, taskId: created.id, boardId: created.blackboard!.id,
      executionId: final.id, snapshot, participants, manifestDigest: manifest.digest, entries: final.entries,
      checkpoint: final.checkpoint, promptReservations: final.modelRequestCount, leaseReleased: final.leaseToken === null });
    reports.push({ label, status: final.status });
  }
  }
} catch (error) {
  budget.stoppedBy ??= error instanceof Error ? error.name + (/^[A-Z_]+$/u.test(error.message) ? `:${error.message}` : "") : "UNKNOWN";
  process.exitCode = 1;
} finally {
  for (const label of ["sequential-collaboration", "network-collaboration"]) if (!resume && !reports.some((item) => item.label === label))
    await save(label, { status: "NOT_EXECUTED", reason: budget.stoppedBy ?? "No disponible" });
  await save("prompt-budget", { ...budget, reports, status: reports.length === 2 && reports.every(({ status }) => status === "COMPLETED")
    ? "COMPLETED" : "PARTIAL", limitation: "Reservas persistidas antes del envío; no representan solicitudes HTTP internas." });
  await engine?.close();
  await db.$disconnect();
  console.log(JSON.stringify({ reports, budget }));
}
