import { randomUUID } from "node:crypto";
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertTestDatabaseUrl,
  createPrismaClient,
} from "../../packages/database/src/index.js";
import { ServiceError } from "../../apps/web/lib/server/errors.js";
import {
  requireActiveMembership,
  resolveWorkspacePermissions,
} from "../../apps/web/lib/server/memberships.js";
import {
  archiveProject,
  createProject,
  getProject,
  updateProject,
} from "../../apps/web/lib/server/projects.js";
import {
  getActiveWorkspace,
  setActiveWorkspace,
} from "../../apps/web/lib/server/workspace-context.js";
import {
  archiveWorkspace,
  createWorkspace,
  listWorkspaces,
  updateWorkspace,
} from "../../apps/web/lib/server/workspaces.js";

loadEnv({ path: resolve(import.meta.dirname, "../../.env"), override: false, quiet: true });

const database = createPrismaClient(assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
));
const suffix = randomUUID();
const ownerId = `owner-${suffix}`;
const memberId = `member-${suffix}`;
let workspaceId = "";
let foreignWorkspaceId = "";

async function cleanup() {
  const ids = [workspaceId, foreignWorkspaceId].filter(Boolean);
  await database.project.deleteMany({ where: { workspaceId: { in: ids } } });
  await database.workspacePreference.deleteMany({
    where: { userId: { in: [ownerId, memberId] } },
  });
  await database.workspaceMembership.deleteMany({ where: { workspaceId: { in: ids } } });
  await database.workspace.deleteMany({ where: { id: { in: ids } } });
  await database.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
}

beforeAll(async () => {
  await database.user.createMany({
    data: [
      {
        id: ownerId,
        name: "Fixture Owner",
        email: `${ownerId}@example.test`,
        emailVerified: true,
      },
      {
        id: memberId,
        name: "Fixture Member",
        email: `${memberId}@example.test`,
        emailVerified: true,
      },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await database.$disconnect();
});

describe("Workspaces, contexto y proyectos aislados", () => {
  it("crea Workspace y OWNER de forma atómica con categoría abierta", async () => {
    const workspace = await createWorkspace(ownerId, {
      name: "Laboratorio Universal",
      description: "Fixture de integración",
      category: "research_collective",
    }, database);
    workspaceId = workspace.id;
    const membership = await requireActiveMembership(ownerId, workspace.id, database);
    expect(membership.role).toBe("OWNER");
    expect(workspace.category).toBe("RESEARCH_COLLECTIVE");
    expect(await getActiveWorkspace(ownerId, database)).toMatchObject({ id: workspace.id });

    const foreign = await createWorkspace(memberId, {
      name: "Espacio independiente",
      category: "PERSONAL",
    }, database);
    foreignWorkspaceId = foreign.id;
    await database.workspaceMembership.create({
      data: {
        workspaceId,
        userId: memberId,
        role: "MEMBER",
      },
    });
  });

  it("lista solo Workspaces autorizados y aplica OWNER/MEMBER", async () => {
    const ownerList = await listWorkspaces(ownerId, {}, database);
    expect(ownerList.map(({ workspace }) => workspace.id)).toEqual([workspaceId]);
    const memberList = await listWorkspaces(memberId, {}, database);
    expect(memberList.map(({ workspace }) => workspace.id).sort())
      .toEqual([foreignWorkspaceId, workspaceId].sort());
    expect(resolveWorkspacePermissions("MEMBER").editProject).toBe(false);
    await expect(updateWorkspace(memberId, workspaceId, {
      name: "Escalada",
    }, database)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("protege selección de contexto e invalida membresías inactivas", async () => {
    await expect(setActiveWorkspace(ownerId, foreignWorkspaceId, database))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await setActiveWorkspace(memberId, workspaceId, database);
    expect(await getActiveWorkspace(memberId, database)).toMatchObject({ id: workspaceId });
    await database.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId, userId: memberId } },
      data: { status: "INACTIVE" },
    });
    expect(await getActiveWorkspace(memberId, database)).toBeNull();
    await database.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId, userId: memberId } },
      data: { status: "ACTIVE" },
    });
  });

  it("registra fixtures tecnológicos y arquitectónicos universales sin inspección", async () => {
    const fixtures = [
      ["Monolito", "C:\\fixtures\\monolith", "EXISTING", ["MONOLITH"]],
      ["REST API", "C:\\fixtures\\rest-api", "EXISTING", ["REST_API"]],
      ["Frontend SSR", "C:\\fixtures\\frontend", "EXISTING", ["FRONTEND", "SSR"]],
      ["Aplicación móvil", "C:\\fixtures\\mobile", "NEW", ["MOBILE", "API_CLIENT"]],
      ["Proyecto Python", "C:\\fixtures\\python", "UNKNOWN", []],
      ["Proyecto Java", "C:\\fixtures\\java", "MIGRATING", []],
      ["Librería", "C:\\fixtures\\library", "EXISTING", ["LIBRARY"]],
      ["Infraestructura", "C:\\fixtures\\infra", "EXISTING", ["INFRASTRUCTURE_AS_CODE"]],
      ["Monorepo mixto", "C:\\fixtures\\monorepo", "EXISTING", ["MONOREPO", "MICROSERVICES"]],
      ["Arquitectura propia", "C:\\fixtures\\custom", "UNKNOWN", ["CUSTOM_ARCHITECTURE"]],
      ["Tecnología desconocida", "C:\\fixtures\\unknown", "UNKNOWN", []],
      ["Proyecto nuevo vacío", "C:\\fixtures\\empty", "NEW", []],
      ["Proyecto sin Git", "C:\\fixtures\\no-git", "EXISTING", ["AUTOMATION"]],
    ] as const;
    for (const [name, localPath, lifecycleStage, architectureTags] of fixtures) {
      await createProject(ownerId, {
        workspaceId,
        name,
        localPath,
        lifecycleStage,
        architectureTags,
        description: "Fixture declarativo; el directorio no necesita existir",
      }, database);
    }
    const projects = await database.project.findMany({ where: { workspaceId } });
    expect(projects).toHaveLength(fixtures.length);
    expect(projects.every((project) =>
      project.pathVerificationStatus === "NOT_VERIFIED"
      && project.analysisStatus === "NOT_ANALYZED")).toBe(true);
    expect(projects.find(({ name }) => name === "Tecnología desconocida"))
      .toMatchObject({ classificationMode: "AUTO_DETECT", architectureTags: [] });
  });

  it("impide duplicación sintáctica de rutas y creación como MEMBER", async () => {
    await expect(createProject(ownerId, {
      workspaceId,
      name: "Ruta duplicada",
      localPath: "c:/FIXTURES/Monolith",
      lifecycleStage: "EXISTING",
      architectureTags: [],
    }, database)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createProject(memberId, {
      workspaceId,
      name: "Escalada Member",
      localPath: "C:\\fixtures\\member-escalation",
      lifecycleStage: "NEW",
      architectureTags: [],
    }, database)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("evita IDOR, mass assignment y operaciones cross-workspace", async () => {
    const project = await database.project.findFirstOrThrow({ where: { workspaceId } });
    await expect(getProject(memberId, foreignWorkspaceId, project.id, database))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateProject(memberId, foreignWorkspaceId, project.id, {
      name: "Cross tenant",
    }, database)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateProject(ownerId, workspaceId, project.id, {
      workspaceId: foreignWorkspaceId,
    }, database)).rejects.toBeInstanceOf(Error);
    await expect(archiveProject(memberId, foreignWorkspaceId, project.id, database))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("archiva lógicamente proyectos y Workspaces e invalida contexto", async () => {
    const project = await database.project.findFirstOrThrow({
      where: { workspaceId, status: "ACTIVE" },
    });
    await archiveProject(ownerId, workspaceId, project.id, database);
    expect(await database.project.findUnique({ where: { id: project.id } }))
      .toMatchObject({ status: "ARCHIVED", archivedAt: expect.any(Date) });
    await expect(updateProject(ownerId, workspaceId, project.id, {
      name: "No editable",
    }, database)).rejects.toMatchObject({ code: "INACTIVE" });

    await setActiveWorkspace(ownerId, workspaceId, database);
    await archiveWorkspace(ownerId, workspaceId, database);
    expect(await getActiveWorkspace(ownerId, database)).toBeNull();
    await expect(requireActiveMembership(ownerId, workspaceId, database))
      .rejects.toBeInstanceOf(ServiceError);
  });
});
