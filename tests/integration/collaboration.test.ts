import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { afterAll, beforeAll, expect, it } from "vitest";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { setupEcosystem } from "../fixtures/ecosystem.ts";
import { cleanupCollaboration } from "../fixtures/collaboration.ts";
import { changeTask, getTask, listTasks } from "../../apps/web/lib/server/collaboration.ts";
import { buildCollaborationContext } from "../../apps/web/lib/server/collaboration-protocol.ts";
import { claimNextWorkerAnalysis, renewLease } from "../../apps/worker/src/queue.ts";

config({ path: resolve(import.meta.dirname, "../../.env"), quiet: true });
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
let fixture: Awaited<ReturnType<typeof setupEcosystem>>;
let projects: string[];
const artifact = async (file: string, data: unknown) => {
  if (process.env.MAP_EXPORT_COLLABORATION_EVIDENCE !== "1") return;
  await mkdir("artifacts", { recursive: true });
  await writeFile(`artifacts/phase-06-${file}.json`, `${JSON.stringify(data, null, 2)}\n`);
};
const send = (raw: unknown) => changeTask(fixture.ownerId, fixture.workspaceId, raw, db);
const input = { title: "Blackboard de prueba", objective: "Compartir datos", criteria: ["Documentar hallazgos"] };

beforeAll(async () => {
  fixture = await setupEcosystem(db, "b");
  projects = (await fixture.runReports()).map(({ project }) => project.id);
}, 20000);

afterAll(async () => {
  if (fixture) {
    await cleanupCollaboration(db, [fixture.workspaceId]);
    await fixture.cleanup();
  }
  await db.$disconnect();
});

it("persiste publicaciones concurrentes, orden causal, idempotencia e inmutabilidad", async () => {
  await send({ action: "create", data: { ...input, pattern: "PARALLEL", projectIds: projects.slice(0, 2) } });
  const task = (await listTasks(fixture.ownerId, fixture.workspaceId, db)).tasks[0]!;
  const publish = (requestKey: string) => ({ action: "publish", taskId: task.id,
    data: { requestKey, kind: "FINDING", title: "Hallazgo", content: `Resultado sintético ${requestKey}` } });
  await Promise.all([send(publish("one")), send(publish("two")), send(publish("one"))]);
  const detail = await getTask(fixture.ownerId, fixture.workspaceId, task.id, db);
  expect(detail.entries.map(({ sequence }) => sequence)).toEqual([1, 2]);
  expect(detail.task.projects).toHaveLength(2);
  expect(detail.task.blackboard?.revision).toBe(2);
  await expect(send({ ...publish("one"), data: { ...publish("one").data, content: "Cambio ilícito" } })).rejects.toMatchObject({ status: 409 });
  await expect(db.collaborationEntry.update({ where: { id: detail.entries[0]!.id }, data: { kind: "DECISION" } })).rejects.toThrow();
  await artifact("blackboard-persistence", { source: "POSTGRES_TEST", status: "VERIFIED", taskId: task.id, boardId: detail.task.blackboard?.id,
    projects: detail.task.projects.map(({ projectId }) => projectId), entries: detail.entries, immutable: true });
  await artifact("concurrency-recovery", { source: "POSTGRES_TEST", status: "PARTIAL", concurrentWrites: 3,
    persisted: 2, duplicateReplay: true, limitation: "Este caso valida publicaciones concurrentes, no recuperación de sesión." });
});

it("registra preguntas y respuestas privadas, rechaza escalada y mantiene lectura MEMBER", async () => {
  await send({ action: "create", data: { ...input, pattern: "NETWORK" } });
  const taskId = (await listTasks(fixture.ownerId, fixture.workspaceId, db)).tasks[0]!.id;
  await send({ action: "publish", taskId, data: { requestKey: "q", kind: "QUESTION", title: "Pregunta privada", content: "Dato limitado", visibility: "OWNER" } });
  const first = (await getTask(fixture.ownerId, fixture.workspaceId, taskId, db)).entries[0]!;
  const answer = { action: "publish", taskId, data: { requestKey: "a", kind: "ANSWER", title: "Respuesta",
    content: "Revisión humana", replyToId: first.id } };
  await expect(send(answer)).rejects.toMatchObject({ status: 409 });
  await send({ ...answer, data: { ...answer.data, visibility: "OWNER" } });
  await expect(changeTask(fixture.memberId, fixture.workspaceId, answer, db)).rejects.toMatchObject({ status: 403 });
  await expect(getTask(fixture.ownerId, randomUUID(), taskId, db)).rejects.toMatchObject({ status: 404 });
  await expect(send({ ...answer, data: { ...answer.data, authorId: "agent", participantId: "fake" } })).rejects.toMatchObject({ name: "ZodError" });
  const owned = await getTask(fixture.ownerId, fixture.workspaceId, taskId, db);
  const member = await getTask(fixture.memberId, fixture.workspaceId, taskId, db);
  expect(member.entries).toEqual([]);
  expect(owned.entries[1]?.correlationId).toBe(first.correlationId);
  await artifact("message-protocol", { status: "VERIFIED", source: "POSTGRES_TEST", entries: owned.entries });
  const context = buildCollaborationContext({ participantId: "a", projectId: "b", objective: "Revisar", criteria: ["C"],
    responsibilities: "Revisar", constraints: [], focus: [first.id],
    entries: owned.entries.map((entry) => ({ ...entry, recipients: [], projectIds: [], content: "Privado" })) });
  expect(context.messages).toEqual([]);
  await artifact("context-selection", { status: "VERIFIED", source: "DETERMINISTIC", context,
    excludedPrivate: owned.entries.map(({ id }) => id) });
  await artifact("security-validation", { status: "VERIFIED", memberWriteDenied: true, crossWorkspaceDenied: true,
    spoofingDenied: true, audienceEscalationDenied: true });
});

it("protege el lease recuperado y permite cancelar un trabajo pendiente sin borrar publicaciones", async () => {
  await send({ action: "create", data: { ...input, title: "Lease", pattern: "SEQUENTIAL" } });
  const task = (await listTasks(fixture.ownerId, fixture.workspaceId, db)).tasks.find(({ title }) => title === "Lease")!;
  const board = (await getTask(fixture.ownerId, fixture.workspaceId, task.id, db)).task.blackboard!;
  await send({ action: "publish", taskId: task.id, data: {
    requestKey: "before", kind: "FINDING", title: "Hallazgo previo", content: "Persistido antes de recuperar",
  } });
  const job = await db.collaborationExecution.create({ data: {
    workspaceId: fixture.workspaceId, taskId: task.id, boardId: board.id, machineId: fixture.machineId, requestedById: fixture.ownerId,
    consentAt: new Date(), snapshot: {}, snapshotDigest: "fixture",
  } });
  const first = await claimNextWorkerAnalysis("phase06-first", db, fixture.machineId);
  expect(first).toMatchObject({ id: job.id, kind: "COLLABORATION" });
  await db.collaborationExecution.update({ where: { id: job.id }, data: { leaseExpiresAt: new Date(0) } });
  const second = await claimNextWorkerAnalysis("phase06-second", db, fixture.machineId);
  expect(second).toMatchObject({ id: job.id, kind: "COLLABORATION" });
  expect(second?.leaseToken).not.toBe(first?.leaseToken);
  expect(await renewLease(first!, "phase06-first", db)).toBe(false);
  await db.collaborationExecution.update({ where: { id: job.id }, data: { status: "PENDING", leaseToken: null, leaseExpiresAt: null } });
  const cancel = { action: "cancelExecution", taskId: task.id, executionId: job.id };
  expect(await send(cancel)).toEqual({ id: job.id, status: "CANCELLED" });
  expect(await send(cancel)).toEqual({ id: job.id, status: "CANCELLED" });
  expect((await getTask(fixture.ownerId, fixture.workspaceId, task.id, db)).entries).toHaveLength(1);
  await artifact("concurrency-recovery", { status: "VERIFIED", source: "POSTGRES_TEST", executionId: job.id,
    obsoleteLeaseRejected: true, pendingCancellationIdempotent: true, retainedEntries: 1,
    limitation: "Recuperación de lease y cancelación pendientes, sin generación activa. El probe real reusó checkpoints." });
});
