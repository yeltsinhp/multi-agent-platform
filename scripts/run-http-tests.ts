import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { config as loadEnv } from "dotenv";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { assertTestDatabaseUrl } from "../packages/database/src/env.ts";

const root = resolve(import.meta.dirname, "..");
const browser = process.argv.includes("--browser");
loadEnv({ path: resolve(root, ".env"), override: false, quiet: true });
process.env.WEB_TEST_URL ??= "http://127.0.0.1:3001";
process.env.DATABASE_URL = assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
process.env.NODE_ENV = "test";
process.env.HTTP_OWNER_EMAIL = `http-owner-${randomUUID()}@example.test`;
process.env.HTTP_MEMBER_EMAIL = `http-member-${randomUUID()}@example.test`;
process.env.HTTP_OWNER_PASSWORD = `${randomBytes(18).toString("base64url")}Aa1!`;
process.env.HTTP_MEMBER_PASSWORD = `${randomBytes(18).toString("base64url")}Bb2!`;

const [{ getPrisma }, { createAuth }, { createWorkspace }] = await Promise.all([
  import("../packages/database/src/index.ts"),
  import("../apps/web/lib/auth.ts"),
  import("../apps/web/lib/server/workspaces.ts"),
]);
const auth = createAuth({ allowSignUp: true });
const owner = await auth.api.signUpEmail({
  body: {
    name: "HTTP Owner",
    email: process.env.HTTP_OWNER_EMAIL,
    password: process.env.HTTP_OWNER_PASSWORD,
  },
});
const member = await auth.api.signUpEmail({
  body: {
    name: "HTTP Member",
    email: process.env.HTTP_MEMBER_EMAIL,
    password: process.env.HTTP_MEMBER_PASSWORD,
  },
});
const database = getPrisma();
const sharedWorkspace = await createWorkspace(owner.user.id, {
  name: "HTTP Shared Workspace",
  category: "TEAM",
}, database);
await database.workspaceMembership.create({
  data: {
    workspaceId: sharedWorkspace.id,
    userId: member.user.id,
    role: "MEMBER",
  },
});
process.env.HTTP_OWNER_ID = owner.user.id;
process.env.HTTP_MEMBER_ID = member.user.id;
process.env.HTTP_SHARED_WORKSPACE_ID = sharedWorkspace.id;
const fixtureDirectory = browser
  ? await mkdtemp(resolve(root, "sandbox/analyzer-fixtures/e2e-"))
  : undefined;
if (fixtureDirectory !== undefined) {
  process.env.MAP_BROWSER_TEST = "1";
  process.env.ANALYZER_E2E_FIXTURE = fixtureDirectory;
  process.env.MAP_LOCAL_STATE_DIR = resolve(fixtureDirectory, ".state");
  process.env.MAP_ANALYZER_FIXTURE_AI = "0";
}

const require = createRequire(import.meta.url);
const nextCli = require.resolve("next/dist/bin/next");
const vitestCli = resolve(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const server = spawn(
  process.execPath,
  [nextCli, "start", "-H", "127.0.0.1", "-p", "3001"],
  {
    cwd: resolve(root, "apps/web"),
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let serverError = "";
server.stderr?.on("data", (chunk: Buffer) => {
  serverError += chunk.toString();
});
server.stdout?.resume();

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`El servidor finalizó antes de las pruebas: ${serverError}`);
    }
    try {
      const response = await fetch(`${process.env.WEB_TEST_URL}/login`);
      if (response.ok) return;
    } catch {
      // El socket aún no está listo.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  }
  throw new Error("El servidor web no estuvo listo dentro del plazo");
}

async function cleanup(): Promise<void> {
  const userIds = [owner.user.id, member.user.id];
  const memberships = await database.workspaceMembership.findMany({
    where: { userId: { in: userIds } },
    select: { workspaceId: true },
  });
  const workspaceIds = [...new Set(memberships.map(({ workspaceId }) => workspaceId))];
  const where = { workspaceId: { in: workspaceIds } };
  const { cleanupEcosystems } = await import("../tests/fixtures/ecosystem.ts");
  await cleanupEcosystems(database, workspaceIds);
  const { cleanupSpecialists } = await import("../tests/fixtures/specialists.ts");
  const { cleanupCollaboration } = await import("../tests/fixtures/collaboration.ts");
  await database.connectionProfile.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
  await cleanupCollaboration(database, workspaceIds);
  await cleanupSpecialists(database, workspaceIds);
  const machine = fixtureDirectory === undefined ? null
    : await import("../packages/project-analyzer/src/local-machine.ts")
      .then(({ loadLocalMachineIdentity }) => loadLocalMachineIdentity(process.env.MAP_LOCAL_STATE_DIR));
  await database.projectClassificationConfirmation.deleteMany({ where });
  await database.projectAnalysis.deleteMany({ where });
  await database.projectAccessGrant.deleteMany({ where });
  await database.projectLocation.deleteMany({ where });
  if (machine !== null) await database.localMachine.deleteMany({ where: { id: machine.id } });
  await database.project.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
  await database.workspacePreference.deleteMany({ where: { userId: { in: userIds } } });
  await database.workspaceMembership.deleteMany({
    where: { workspaceId: { in: workspaceIds } },
  });
  await database.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
  await database.user.deleteMany({ where: { id: { in: userIds } } });
  await database.$disconnect();
  if (fixtureDirectory !== undefined) await rm(fixtureDirectory, { recursive: true, force: true });
}

let exitCode = 1;
try {
  await waitForServer();
  const { prepareFeedbackViews } = await import("../tests/fixtures/feedback-views.ts");
  const feedback = await prepareFeedbackViews(database, owner.user.id, member.user.id);
  try {
    process.env.HTTP_FEEDBACK_WORKSPACE_ID = feedback.workspaceId;
    process.env.HTTP_FEEDBACK_TASK_ID = feedback.taskId;
    process.env.HTTP_COMPLETION_TASK_ID = feedback.completionTaskId;
    process.env.HTTP_PROVIDER_RECOVERY_ID = feedback.recoveryId;
    const result = spawnSync(
      process.execPath,
      browser
        ? [require.resolve("@playwright/test/cli"), "test"]
        : [vitestCli, "run", "apps/web/tests/http"],
      { cwd: root, env: process.env, stdio: "inherit" },
    );
    if (result.error !== undefined) throw result.error;
    exitCode = result.status ?? 1;
  } finally { await feedback.cleanup(); }
} finally {
  server.kill();
  await cleanup();
}
process.exitCode = exitCode;
