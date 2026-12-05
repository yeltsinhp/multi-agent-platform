import { randomUUID } from "node:crypto";
import { mkdir as makeArtifactDirectory, writeFile as writeArtifact } from "node:fs/promises";
import { config as loadEnv } from "dotenv";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recoveryEvidence, simulatedFamilyUsage, simulatedRecovery } from "../fixtures/provider-recovery.ts";
import {
  assertTestDatabaseUrl,
  createPrismaClient,
  type Prisma,
} from "../../packages/database/src/index.js";
import {
  createAuthorizationDigest,
  analyzerFixtureDirectory,
  verifyProjectRoot,
} from "../../packages/project-analyzer/src/index.js";
import {
  cancelProjectAnalysis,
  getProjectAnalysis,
  resumeBlockedAnalysis,
  startProjectAnalysis,
} from "../../apps/web/lib/server/project-analysis.js";
import { runClaimedAnalysis } from "../../apps/worker/src/analysis-runner.js";
import { claimNextAnalysis, renewLease } from "../../apps/worker/src/queue.js";
import { OpenCodeAdapter } from "../../packages/opencode-adapter/src/index.js";
import type { ExecutionEngine } from "../../packages/opencode-adapter/src/index.js";

loadEnv({ path: resolve(import.meta.dirname, "../../.env"), override: false, quiet: true });
const database = createPrismaClient(assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
));
const suffix = randomUUID();
const frontendProbe = process.env.MAP_REAL_ANALYZER_PROBE === "1"
  && process.env.MAP_ANALYZER_PROBE_FIXTURE === "frontend";
const ownerId = `analyzer-owner-${suffix}`;
const memberId = `analyzer-member-${suffix}`;
const machineId = randomUUID();
let workspaceId = "";
let projectId = "";
let locationId = "";
let grantId = "";
let root = "";

beforeAll(async () => {
  await mkdir(analyzerFixtureDirectory, { recursive: true });
  root = await mkdtemp(join(analyzerFixtureDirectory, "map-worker-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "package.json"), JSON.stringify({
    dependencies: frontendProbe ? { react: "19.3.1" } : { express: "5.1.0" },
  }));
  await writeFile(join(root, "src", frontendProbe ? "App.tsx" : "server.ts"), frontendProbe
    ? "export const App = () => <main>Catálogo de libros ficticio</main>;\n"
    : "import express from 'express';\nconst app = express();\napp.get('/books', (_, res) => res.json([]));\n");
  await writeFile(join(root, "fake-secrets.txt"), "password=fixture_secret_123456789\n");
  await database.user.createMany({
    data: [
      { id: ownerId, name: "Analyzer Owner", email: `${ownerId}@example.test`, emailVerified: true },
      { id: memberId, name: "Analyzer Member", email: `${memberId}@example.test`, emailVerified: true },
    ],
  });
  const workspace = await database.workspace.create({
    data: {
      name: "Analyzer fixture",
      slug: `analyzer-${suffix}`,
      memberships: {
        create: [
          { userId: ownerId, role: "OWNER" },
          { userId: memberId, role: "MEMBER" },
        ],
      },
    },
  });
  workspaceId = workspace.id;
  const project = await database.project.create({
    data: {
      workspaceId,
      name: "REST API fixture",
      slug: `rest-${suffix}`,
      localPath: root,
      normalizedPath: root.toLocaleLowerCase("en-US"),
      lifecycleStage: "EXISTING",
    },
  });
  projectId = project.id;
  await database.localMachine.create({
    data: { id: machineId, name: "Test machine", platform: "win32" },
  });
  const verified = await verifyProjectRoot(root);
  const location = await database.projectLocation.create({
    data: {
      workspaceId,
      projectId,
      machineId,
      registeredPath: root,
      canonicalPath: verified.canonicalPath,
      status: "VERIFIED",
      platform: "win32",
      verificationDigest: verified.verificationDigest,
      verifiedAt: new Date(),
      lastCheckedAt: new Date(),
    },
  });
  locationId = location.id;
  const authorizedAt = new Date();
  const grant = await database.projectAccessGrant.create({
    data: {
      workspaceId,
      projectId,
      locationId,
      requestedById: ownerId,
      authorizedById: ownerId,
      status: "ACTIVE",
      scopes: [
        "VERIFY_LOCATION",
        "INVENTORY_FILES",
        "READ_ALLOWED_FILES",
        "ANALYZE_ALLOWED_INFORMATION",
      ],
      allowAiProcessing: false,
      authorizedAt,
      authorizationDigest: "pending",
    },
  });
  grantId = grant.id;
  await database.projectAccessGrant.update({
    where: { id: grant.id },
    data: {
      authorizationDigest: createAuthorizationDigest({
        grantId: grant.id,
        machineId,
        canonicalPath: verified.canonicalPath,
        verificationDigest: verified.verificationDigest,
        scopes: grant.scopes,
        authorizedAt,
      }),
    },
  });
});

afterAll(async () => {
  await database.projectClassificationConfirmation.deleteMany({ where: { workspaceId } });
  await database.projectAnalysis.deleteMany({ where: { workspaceId } });
  await database.projectAccessGrant.deleteMany({ where: { workspaceId } });
  await database.projectLocation.deleteMany({ where: { workspaceId } });
  await database.project.deleteMany({ where: { workspaceId } });
  await database.workspacePreference.deleteMany({ where: { userId: { in: [ownerId, memberId] } } });
  await database.workspaceMembership.deleteMany({ where: { workspaceId } });
  await database.workspace.deleteMany({ where: { id: workspaceId } });
  await database.localMachine.deleteMany({ where: { id: machineId } });
  await database.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
  await database.$disconnect();
  await rm(root, { recursive: true, force: true });
});

async function pendingAnalysis(version: number) {
  return database.projectAnalysis.create({
    data: {
      workspaceId,
      projectId,
      locationId,
      accessGrantId: grantId,
      requestedById: ownerId,
      version,
      mode: "LOCAL_INVENTORY",
      limitations: [],
    },
  });
}

describe("Worker Project Analyzer", () => {
  it("impide que MEMBER inicie o cancele análisis", async () => {
    await expect(startProjectAnalysis(memberId, {
      workspaceId,
      projectId,
      mode: "LOCAL_INVENTORY",
    }, database)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const analysis = await pendingAnalysis(1);
    await expect(cancelProjectAnalysis(
      memberId,
      workspaceId,
      projectId,
      analysis.id,
      database,
    )).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("reclama una ejecución de forma atómica y evita duplicados concurrentes", async () => {
    const results = await Promise.all([
      claimNextAnalysis("worker-a", database, new Date(), machineId),
      claimNextAnalysis("worker-b", database, new Date(), machineId),
    ]);
    expect(results.filter((item) => item !== null)).toHaveLength(1);
    const claim = results.find((item) => item !== null);
    expect(claim).toBeDefined();
    await runClaimedAnalysis({
      claim: claim!,
      workerId: results[0] === claim ? "worker-a" : "worker-b",
      database,
      machineId,
    });
    const completed = await database.projectAnalysis.findUniqueOrThrow({
      where: { id: claim!.id },
      include: { evidences: true, findings: true, events: true },
    });
    expect(completed.status).toBe("COMPLETED");
    expect(completed.verificationStatus).toBe("NOT_APPLICABLE");
    expect(completed.inventoryFingerprint).toHaveLength(64);
    expect(completed.evidences.some(({ relativePath }) => relativePath === "fake-secrets.txt"))
      .toBe(false);
    expect(completed.findings.some(({ title }) => title === "Express")).toBe(true);
  });

  it("recupera un lease vencido sin duplicar la ejecución", async () => {
    const analysis = await pendingAnalysis(2);
    await database.projectAnalysis.update({
      where: { id: analysis.id },
      data: {
        status: "RUNNING",
        attempt: 1,
        workerId: "worker-crashed",
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() - 1_000),
      },
    });
    const recovered = await claimNextAnalysis("worker-recovery", database, new Date(), machineId);
    expect(recovered?.id).toBe(analysis.id);
    await runClaimedAnalysis({
      claim: recovered!,
      workerId: "worker-recovery",
      database,
      machineId,
    });
    await expect(database.projectAnalysis.findUnique({ where: { id: analysis.id } }))
      .resolves.toMatchObject({ status: "COMPLETED", attempt: 2 });
  });

  it("una cancelación terminal impide que un resultado tardío sobrescriba estado", async () => {
    const analysis = await pendingAnalysis(3);
    const claim = await claimNextAnalysis("worker-late", database, new Date(), machineId);
    expect(claim?.id).toBe(analysis.id);
    await database.projectAnalysis.update({
      where: { id: analysis.id },
      data: {
        status: "CANCELLED",
        completedAt: new Date(),
        cancelRequestedAt: new Date(),
      },
    });
    await runClaimedAnalysis({
      claim: claim!,
      workerId: "worker-late",
      database,
      machineId,
    });
    await expect(database.projectAnalysis.findUnique({ where: { id: analysis.id } }))
      .resolves.toMatchObject({ status: "CANCELLED" });
  });

  it("protege lectura cross-workspace del informe", async () => {
    const analysis = await database.projectAnalysis.findFirstOrThrow({
      where: { projectId, status: "COMPLETED" },
    });
    await expect(getProjectAnalysis(
      memberId,
      "workspace-ajeno",
      projectId,
      analysis.id,
      database,
    )).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  const realProbe = process.env.MAP_REAL_ANALYZER_PROBE === "1";
  const realCancellation = realProbe && process.env.MAP_ANALYZER_PROBE_FIXTURE === "cancellation";
  const recoveryCases = [
    ["SCANNING", 0, "valid"],
    ["ANALYZING", 1, "valid"],
    ["VERIFYING", 2, "valid"],
    ["PROPOSING_AGENTS", 3, "valid"],
    ["ANALYZING", 1, "changed"],
    ["ANALYZING", 1, "model-changed"],
    ["VERIFYING", 2, "revoked"],
  ] as const;
  const matrixResults: Record<string, unknown>[] = [];
  if (!realProbe && process.env.MAP_RECOVERY_MATRIX_EVIDENCE === "1") {
    afterAll(async () => {
      const artifacts = resolve(import.meta.dirname, "../../artifacts");
      await makeArtifactDirectory(artifacts, { recursive: true });
      await writeArtifact(join(artifacts, "phase-03-2-recovery-matrix.json"), `${JSON.stringify({
        kind: "SIMULATED_MODEL_REAL_POSTGRESQL",
        recordedAt: new Date().toISOString(),
        expectedCases: recoveryCases.length,
        passedCases: matrixResults.length,
        cases: matrixResults,
      }, null, 2)}\n`);
    });
  }
  const cases = (realProbe ? [["probe real", 0, "valid"]] as const : [
    ...recoveryCases, ["BUDGET", 0, "budget"], ["MISMATCH", 0, "model-mismatch"], ["PROVIDER", 1, "provider"],
  ] as const)
    .map(([boundary, completed, variant]) => ({ boundary, completed, variant }));
  it.each(cases)(
    "$boundary: persiste, verifica y recupera con $completed respuestas previas ($variant)",
    async ({ boundary, completed, variant }) => {
      const { canonicalPath, verificationDigest } = await verifyProjectRoot(root);
      const grant = await database.projectAccessGrant.findUniqueOrThrow({ where: { id: grantId } });
      const scopes = [...new Set([...grant.scopes, "TRANSMIT_SANITIZED_EVIDENCE" as const])];
      await database.projectAccessGrant.update({
        where: { id: grantId },
        data: {
          scopes: [...scopes],
          allowAiProcessing: true,
          authorizationDigest: createAuthorizationDigest({
            grantId, machineId, canonicalPath, verificationDigest, scopes, authorizedAt: grant.authorizedAt!,
          }),
        },
      });
      const execution = await startProjectAnalysis(ownerId, { workspaceId, projectId, mode: "INTELLIGENT" }, database);
      const workerId = "fixture-opencode-probe";
      const claim = await claimNextAnalysis(workerId, database, new Date(), machineId);
      expect(claim?.id).toBe(execution.id);
      let scanCheckpoint: Prisma.InputJsonValue | undefined;
      let promptCount = 0;
      let mockModel = { providerID: "openai", id: "fixture-model-a" };
      const mock: ExecutionEngine = {
        health: async () => ({ version: "mock", ready: true }),
        resolveModel: async () => ({
          model: mockModel, name: "Modelo simulado", requested: `openai/${mockModel.id}`,
          source: "OPENCODE_MODEL", resolvedAt: new Date().toISOString(),
        }),
        createSession: async (directory, _title, agent, model) => {
          expect(model).toEqual(mockModel);
          return { directory, id: `mock-${randomUUID()}-${agent}` };
        },
         async prompt(sessionId, prompt) {
           promptCount++;
           if (variant === "provider" && promptCount === 2) throw Object.assign(new Error("fixture"), { status: 401 });
          if (scanCheckpoint === undefined) {
            const row = await database.projectAnalysis.findUniqueOrThrow({ where: { id: execution.id } });
            if (row.checkpoint !== null) scanCheckpoint = row.checkpoint;
          }
          const evidence = /"id":"(ev-[a-f0-9]+)"/u.exec(prompt)?.[1];
          const persisted = /"evidenceIds":\["(ev-[a-f0-9]+)"\]/u.exec(prompt)?.[1];
          const result = sessionId.endsWith("project-analyst") ? {
            summary: "Fixture Node.js con Express", purpose: null, architecture: null, architectureTags: [],
            findings: [{ category: "FRAMEWORK", title: "Express", summary: "Dependencia declarada", confidence: "HIGH", evidenceIds: [evidence] }],
            limitations: ["No se ejecutó código"],
          } : sessionId.endsWith("project-verifier") ? {
            verdict: persisted ? "APPROVED" : "REJECTED", approvedFindingIndexes: persisted ? [0] : [],
            rejectedFindingIndexes: [], contradictions: [], correctionRequest: null, limitations: [],
          } : {
            rationale: "Hay una dependencia Express declarada.",
            agents: [{
              identifier: "express-reviewer", name: "Revisor Express", kind: "SUBAGENT", necessity: "OPTIONAL",
              objective: "Revisar convenciones del fixture", responsibilities: [], technologies: ["Express"],
              modules: [], evidenceIds: [persisted], tools: [], minimumPermissions: [], restrictions: [],
              requiredSkills: ["review-express"], delegations: [], completionCriteria: [], reuseAssessment: null,
            }],
            skills: [{
              identifier: "review-express", name: "Revisión Express", category: "CUSTOM_RECOMMENDED",
              objective: "Revisión de convenciones", domain: "Express", agentIdentifiers: ["express-reviewer"],
              evidenceIds: [persisted], reuseAssessment: null, requirements: [], restrictions: [],
            }],
          };
          return { sessionId, text: JSON.stringify(result), model: variant === "model-mismatch"
            ? { ...mockModel, id: "unexpected-model" } : mockModel };
        },
         interrupt: async (sessionId) => ({ sessionId, interrupted: true }),
         isActive: async () => false,
        close: async () => {},
      };
      const adapter = realProbe ? await OpenCodeAdapter.connect() : undefined;
      let cancellationObserved = false;
      let cancellationRequested = false;
      const engine: ExecutionEngine = adapter === undefined ? mock : {
        health: () => adapter.health(),
        resolveModel: (directory) => adapter.resolveModel(directory),
        createSession: (directory, title, agent, model) => adapter.createSession(directory, title, agent, model),
        isActive: (id, signal) => adapter.isActive(id, signal),
        interrupt: (id) => adapter.interrupt(id),
        close: () => adapter.close(),
        async prompt(id, text, signal) {
          if (!realCancellation) return adapter.prompt(id, text, signal);
          // Cancellation is requested through the production service, only for this job.
          const poll = AbortSignal.timeout(15_000);
          let finished = false;
          const response = adapter.prompt(id, text, signal).finally(() => { finished = true; });
          const monitor = (async () => {
            while (!finished && !poll.aborted) {
              if (await adapter.isActive(id, poll)) {
                cancellationObserved = true;
                const cancelled = await cancelProjectAnalysis(ownerId, workspaceId, projectId, execution.id, database);
                cancellationRequested = cancelled.status === "CANCELLATION_REQUESTED";
                return;
              }
              await new Promise((done) => setTimeout(done, 125));
            }
          })().catch(() => undefined);
          try {
            const result = await response;
            // No further stage may prompt when the first generation finishes before cancellation.
            throw Object.assign(new Error("La generación terminó antes de confirmar la cancelación"), { model: result.model });
          } finally {
            await monitor;
          }
        },
      };
      const heartbeat = setInterval(() => { void renewLease(claim!, workerId, database).catch(() => undefined); }, 8_000);
      try {
         await runClaimedAnalysis({ claim: claim!, workerId, machineId, database, engine, modelTimeoutMs: 50_000,
          modelPromptLimit: realCancellation || variant === "budget" ? 1
             : process.env.MAP_ANALYZER_PROBE_REMAINING === "3" && realProbe ? 3 : 5 });
          if (variant === "provider") {
            const before = await database.projectAnalysis.findUniqueOrThrow({ where: { id: execution.id } });
            const usageBefore = await simulatedFamilyUsage(database, workspaceId, "PROJECT");
           expect(before).toMatchObject({ status: "BLOCKED", errorCode: "OPENCODE_AUTH", modelRequestCount: 2, activeSessionId: null });
           expect(before.modelCheckpoints).toHaveProperty("ANALYZING");
           expect(await claimNextAnalysis(workerId, database, new Date(), machineId)).toBeNull();
           expect(await simulatedRecovery(database, machineId, "fixture-other-model")).toBe(true);
           await expect(resumeBlockedAnalysis(ownerId, workspaceId, projectId, execution.id, database)).rejects.toMatchObject({ status: 409 });
           expect(await simulatedRecovery(database, machineId, mockModel.id)).toBe(false);
           await resumeBlockedAnalysis(ownerId, workspaceId, projectId, execution.id, database);
           const resumed = await claimNextAnalysis(workerId, database, new Date(), machineId);
           expect(resumed?.id).toBe(execution.id);
           await runClaimedAnalysis({ claim: resumed!, workerId, machineId, database, engine });
           const after = await database.projectAnalysis.findUniqueOrThrow({ where: { id: execution.id }, include: { events: true } });
           expect(after).toMatchObject({ status: "COMPLETED", modelRequestCount: 4, leaseToken: null });
           expect(after.events.some(({ type }) => type === "stage.reused")).toBe(true);
            expect(promptCount).toBe(4);
            const usageAfter = await simulatedFamilyUsage(database, workspaceId, "PROJECT");
            expect(usageAfter.reserved - usageBefore.reserved).toBe(2);
            expect(usageAfter.recoveries - usageBefore.recoveries).toBe(1);
            expect(usageAfter.observedResponses - usageBefore.observedResponses).toBe(2);
            await recoveryEvidence("PROJECT", { family: "PROJECT", executionId: execution.id, status: after.status,
              budgetBefore: before.modelRequestCount, budgetAfter: after.modelRequestCount, reused: "ANALYZING",
              leaseReleased: !after.leaseToken, usage: { before: usageBefore, after: usageAfter } });
           return;
         }
        const result = await database.projectAnalysis.findUniqueOrThrow({
          where: { id: execution.id },
          include: {
            sessions: { select: { role: true, sessionId: true } },
            events: { select: { type: true, actor: true, detail: true, createdAt: true } },
            agentRecommendations: { select: {
              identifier: true, kind: true, necessity: true, responsibilities: true, technologies: true,
              modules: true, evidenceIds: true, requiredSkills: true, objective: true, minimumPermissions: true,
            } },
            skillRecommendations: { select: { identifier: true, domain: true, category: true, evidenceIds: true } },
            evidences: { select: { id: true, relativePath: true, digest: true } },
          },
        });
        const report = result.report as {
          detectedClassification?: unknown; technologies?: unknown;
          blackboard?: { analyst?: { limitations?: unknown }; verifier?: { limitations?: unknown } };
        } | null;
        if (realProbe) {
          const probeEvidence = {
          fixture: realCancellation ? "cancellation" : frontendProbe ? "frontend" : "rest-api", analysisId: execution.id,
          status: result.status, verification: result.verificationStatus, fingerprint: result.inventoryFingerprint,
          requests: result.modelRequestCount, corrections: result.correctionRounds,
          errorCode: result.errorCode, sessions: result.sessions, events: result.events,
          agents: result.agentRecommendations, skills: result.skillRecommendations,
          architecture: report?.detectedClassification ?? null, technologies: report?.technologies ?? [],
          evidence: result.evidences,
          durationMs: result.startedAt === null || result.completedAt === null ? null
            : result.completedAt.getTime() - result.startedAt.getTime(),
          leaseReleased: result.leaseToken === null && result.leaseExpiresAt === null,
          cancellationObserved, cancellationRequested,
          retryEventsBySession: await Promise.all(result.sessions.map(async ({ sessionId }) =>
            ({ sessionId, observed: await adapter?.observedRetries(sessionId) ?? null }))),
          limitations: [...result.limitations, report?.blackboard?.analyst?.limitations,
            report?.blackboard?.verifier?.limitations].filter(Boolean),
          };
          if (process.env.MAP_ANALYZER_EVIDENCE_FILE !== undefined) {
            await writeArtifact(process.env.MAP_ANALYZER_EVIDENCE_FILE, `${JSON.stringify(probeEvidence, null, 2)}\n`, { flag: "wx" });
          } else {
            console.log(`ANALYZER_EVIDENCE ${JSON.stringify(probeEvidence)}`);
          }
        }
        if (variant === "budget" || variant === "model-mismatch") {
          expect(promptCount).toBe(1);
          expect(result.sessions).toHaveLength(1);
          expect(result).toMatchObject({
            status: variant === "budget" ? "FAILED" : "BLOCKED",
            errorCode: variant === "budget" ? "MODEL_REQUEST_LIMIT" : "MODEL_UNAVAILABLE",
            modelRequestCount: 1, leaseToken: null, leaseExpiresAt: null,
          });
          if (variant === "model-mismatch") expect(result.modelCheckpoints).toBeNull();
          return;
        }
        if (realCancellation) {
          expect(result.modelRequestCount).toBe(1);
          expect(cancellationObserved && cancellationRequested).toBe(true);
          expect(result.events.some(({ type }) => type === "engine.interruption_confirmed")).toBe(true);
          expect(result).toMatchObject({ status: "CANCELLED", leaseToken: null, leaseExpiresAt: null });
          await runClaimedAnalysis({ claim: claim!, workerId, machineId, database, engine });
          await expect(database.projectAnalysis.findUnique({ where: { id: execution.id } }))
            .resolves.toMatchObject({ status: "CANCELLED", modelRequestCount: 1 });
          return;
        }
        expect(new Set(result.sessions.map(({ sessionId }) => sessionId)).size).toBe(3);
        expect(result.status).toBe("COMPLETED");
        expect(result.verificationStatus).toBe("APPROVED");
        if (!realProbe) {
          expect(result.agentRecommendations.length).toBeGreaterThan(0);
          expect(result.skillRecommendations.length).toBeGreaterThan(0);
          expect(result.modelCheckpoints).toMatchObject({
            ANALYZING: { selection: { model: mockModel }, effectiveModel: mockModel },
            VERIFYING: { selection: { model: mockModel }, effectiveModel: mockModel },
            PROPOSING_AGENTS: { selection: { model: mockModel }, effectiveModel: mockModel },
          });
        }
        if (!realProbe) {
          // Reconstruye el corte persistido; el motor de esta prueba no usa red.
          expect(scanCheckpoint).toBeDefined();
          const saved = result.modelCheckpoints as Prisma.InputJsonObject;
          const stages = ["ANALYZING", "VERIFYING", "PROPOSING_AGENTS"].slice(0, completed);
          const modelCheckpoints: Prisma.InputJsonObject = Object.fromEntries(stages.map((stage) => [stage, saved[stage]]));
          await database.agentRecommendation.deleteMany({ where: { analysisId: execution.id } });
          await database.skillRecommendation.deleteMany({ where: { analysisId: execution.id } });
          await database.projectAnalysis.update({
            where: { id: execution.id },
            data: {
              status: "RUNNING", leaseExpiresAt: new Date(0), checkpoint: scanCheckpoint!,
              modelCheckpoints, modelRequestCount: completed,
            },
          });
          if (variant === "changed") {
            await writeFile(join(root, "package.json"), '{"dependencies":{"express":"5.1.1"}}');
          }
          if (variant === "model-changed") mockModel = { ...mockModel, id: "fixture-model-b" };
          if (variant === "revoked") {
            await database.projectAccessGrant.update({
              where: { id: grantId }, data: { status: "REVOKED", revokedAt: new Date() },
            });
          }
          const contenders = await Promise.all([
            claimNextAnalysis(workerId, database, new Date(), machineId),
            claimNextAnalysis(`${workerId}-competitor`, database, new Date(), machineId),
          ]);
          expect(contenders.filter(Boolean)).toHaveLength(1);
          const recovery = contenders.find(Boolean);
          expect(recovery?.id).toBe(execution.id);
          await runClaimedAnalysis({ claim: recovery!, workerId, machineId, database, engine });
          const recovered = await database.projectAnalysis.findUniqueOrThrow({
            where: { id: execution.id }, include: { events: true, agentRecommendations: true },
          });
          const events = recovered.events.filter(({ sequence }) => sequence > result.events.length);
          const reused = events.filter(({ type }) => type === "stage.reused").map(({ detail }) => detail);
          const expectedCalls = variant === "revoked" ? 0 : variant === "valid" ? 3 - completed : 3;
          expect(promptCount - 3).toBe(expectedCalls);
          expect(recovered).toMatchObject({
            status: variant === "revoked" ? "BLOCKED" : "COMPLETED",
            modelRequestCount: completed + expectedCalls, attempt: 2,
          });
          expect(events.filter(({ type }) => type === "scan.reused"))
            .toHaveLength(variant === "valid" || variant === "model-changed" ? 1 : 0);
          expect(reused).toHaveLength(variant === "valid" ? completed : 0);
          if (variant === "changed") expect(recovered.inventoryFingerprint).not.toBe(result.inventoryFingerprint);
          if (variant !== "revoked") expect(recovered.agentRecommendations.length).toBeGreaterThan(0);
          await runClaimedAnalysis({ claim: claim!, workerId, machineId, database, engine });
          expect(promptCount - 3).toBe(expectedCalls);
          await expect(database.projectAnalysis.findUnique({ where: { id: execution.id } }))
            .resolves.toMatchObject({ status: recovered.status, modelRequestCount: recovered.modelRequestCount });
          matrixResults.push({ boundary, variant, analysisId: execution.id, status: recovered.status,
            reused, callsAfterRecovery: expectedCalls, events: events.map(({ type }) => type) });
        }
      } finally {
        if (variant === "revoked") {
          await database.projectAccessGrant.update({
            where: { id: grantId }, data: { status: "ACTIVE", revokedAt: null },
          });
        }
        clearInterval(heartbeat);
        await engine.close();
      }
    },
    270_000,
  );

  it.skipIf(realProbe)("reconcilia una cancelación idempotente si el motor tarda en quedar inactivo", async () => {
    const queued = await startProjectAnalysis(ownerId, { workspaceId, projectId, mode: "INTELLIGENT" }, database);
    const workerId = "worker-cancellation";
    const claim = await claimNextAnalysis(workerId, database, new Date(), machineId);
    expect(claim?.id).toBe(queued.id);
    let activityAvailable = false;
    const engine: ExecutionEngine = {
      health: async () => ({ version: "mock", ready: true }),
      createSession: async (directory) => ({ directory, id: `cancel-${suffix}` }),
      async prompt(_sessionId, _prompt, signal) {
        await expect(cancelProjectAnalysis(ownerId, workspaceId, projectId, queued.id, database))
          .resolves.toMatchObject({ status: "CANCELLATION_REQUESTED" });
        await expect(cancelProjectAnalysis(ownerId, workspaceId, projectId, queued.id, database))
          .resolves.toMatchObject({ status: "CANCELLATION_REQUESTED" });
        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
      async isActive() {
        if (!activityAvailable) throw new Error("actividad temporalmente no disponible");
        return false;
      },
      interrupt: async (sessionId) => ({ sessionId, interrupted: true }),
      close: async () => {},
    };
    await runClaimedAnalysis({ claim: claim!, workerId, machineId, database, engine });
    await expect(database.projectAnalysis.findUnique({ where: { id: queued.id } }))
      .resolves.toMatchObject({ status: "BLOCKED", errorCode: "INTERRUPTION_UNCONFIRMED", activeSessionId: `cancel-${suffix}` });
    activityAvailable = true;
    const recovery = await claimNextAnalysis(workerId, database, new Date(), machineId);
    expect(recovery?.id).toBe(queued.id);
    await runClaimedAnalysis({ claim: recovery!, workerId, machineId, database, engine });
    await expect(database.projectAnalysis.findUnique({ where: { id: queued.id } }))
      .resolves.toMatchObject({ status: "CANCELLED", activeSessionId: null, modelRequestCount: 1 });
  });

  it.skipIf(realProbe)("pausa nuevas solicitudes inteligentes ante un 429 simulado", async () => {
    const input = { workspaceId, projectId, mode: "INTELLIGENT" };
    const queued = await startProjectAnalysis(ownerId, input, database);
    const workerId = "worker-provider-limit";
    const claim = await claimNextAnalysis(workerId, database, new Date(), machineId);
    expect(claim?.id).toBe(queued.id);
    const engine: ExecutionEngine = {
      health: async () => ({ version: "mock", ready: true }),
      createSession: async (directory, _title, agent) => ({ directory, id: `rate-${suffix}-${agent}` }),
      prompt: async () => { throw Object.assign(new Error("Límite simulado"), { status: 429 }); },
      isActive: async () => false,
      interrupt: async (sessionId) => ({ sessionId, interrupted: true }),
      close: async () => {},
    };
    await runClaimedAnalysis({ claim: claim!, workerId, machineId, database, engine });
    await expect(database.projectAnalysis.findUnique({ where: { id: queued.id } }))
      .resolves.toMatchObject({ status: "BLOCKED", errorCode: "OPENCODE_RATE_LIMIT", modelRequestCount: 1 });
    await expect(startProjectAnalysis(ownerId, input, database)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(resumeBlockedAnalysis(ownerId, workspaceId, projectId, queued.id, database))
      .rejects.toMatchObject({ code: "CONFLICT" });
    await database.localMachine.update({
      where: { id: machineId }, data: { providerPauseCode: null, providerPausedAt: null },
    });
    await expect(resumeBlockedAnalysis(memberId, workspaceId, projectId, queued.id, database))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(resumeBlockedAnalysis(ownerId, workspaceId, projectId, queued.id, database))
      .resolves.toEqual({ id: queued.id, status: "PENDING" });
    await expect(database.projectAnalysis.findUnique({ where: { id: queued.id } }))
      .resolves.toMatchObject({ modelRequestCount: 1, inventoryFingerprint: expect.any(String) });
    await cancelProjectAnalysis(ownerId, workspaceId, projectId, queued.id, database);
  });

  it.skipIf(realProbe)("impide iniciar trabajos duplicados y aplica revocación antes de la lectura", async () => {
    const input = { workspaceId, projectId, mode: "LOCAL_INVENTORY" };
    const queued = await startProjectAnalysis(ownerId, input, database);
    await expect(startProjectAnalysis(ownerId, input, database)).rejects.toMatchObject({ code: "CONFLICT" });
    const workerId = "worker-revoked";
    const claim = await claimNextAnalysis(workerId, database, new Date(), machineId);
    expect(claim?.id).toBe(queued.id);
    await database.projectAccessGrant.update({
      where: { id: grantId }, data: { status: "REVOKED", revokedAt: new Date() },
    });
    await runClaimedAnalysis({ claim: claim!, workerId, machineId, database });
    await expect(database.projectAnalysis.findUnique({ where: { id: queued.id } }))
      .resolves.toMatchObject({ status: "BLOCKED", inventoryFingerprint: null });
  });
});
