import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient, assertTestDatabaseUrl } from "@multi-agent-platform/database";

const require = createRequire(import.meta.url);

test("OWNER registra tarea y publica en Blackboard; MEMBER consulta sin mutar", async ({ page, browser }) => {
  await login(page, "OWNER");
  await page.goto("/dashboard/tasks");
  await page.getByLabel("Título", { exact: true }).fill("Tarea visual");
  await page.getByLabel("Objetivo", { exact: true }).fill("Revisar contrato");
  await page.getByLabel("Criterios (uno por línea)").fill("Registrar una observación");
  await page.getByRole("button", { name: "Crear tarea" }).click();
  await expect(page.getByRole("heading", { name: "Tarea visual" })).toBeVisible();
  await page.getByLabel("Título de publicación").fill("Hallazgo visible");
  await page.getByLabel("Contenido", { exact: true }).fill("La revisión es estática.");
  await page.getByLabel("Tipo", { exact: true }).selectOption("FINDING");
  await page.getByRole("button", { name: "Publicar en Blackboard" }).click();
  await expect(page.getByRole("heading", { name: /#1 · FINDING · Hallazgo visible/u })).toBeVisible();
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    await member.goto(page.url());
    await expect(member.getByText("La revisión es estática.", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Publicar en Blackboard" })).toHaveCount(0);
  } finally { await member.close(); }
});

test("el Blackboard muestra un conflicto abierto sin sobrescribir las alternativas", async ({ page, browser }) => {
  await login(page, "OWNER");
  await page.goto("/dashboard/tasks");
  await page.getByLabel("Título", { exact: true }).fill("Conflicto visual");
  await page.getByLabel("Objetivo", { exact: true }).fill("Formato del contrato");
  await page.getByLabel("Criterios (uno por línea)").fill("Conservar identificadores");
  await page.getByRole("button", { name: "Crear tarea" }).click();
  await expect(page.getByRole("heading", { name: "Conflicto visual" })).toBeVisible();
  for (const option of ["string", "integer"]) {
    await page.getByLabel("Tipo", { exact: true }).selectOption("DECISION");
    await page.getByLabel("Título de publicación").fill(option);
    await page.getByLabel("Contenido", { exact: true }).fill(`Formato ${option}`);
    await page.getByLabel("Clave exclusiva (opcional)").fill("wire-format");
    await page.getByLabel("Opción de decisión (opcional)").fill(option);
    await page.getByRole("button", { name: "Publicar en Blackboard" }).click();
    await expect(page.getByRole("heading", { name: new RegExp(`DECISION · ${option}$`, "u") })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "wire-format · OPEN" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Autorizar resolución" })).toHaveCount(0);
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    await member.goto(page.url());
    await expect(member.getByRole("heading", { name: "wire-format · OPEN" })).toBeVisible();
    await expect(member.getByRole("button", { name: "Registrar conflicto" })).toHaveCount(0);
  } finally { await member.close(); }
});

test("muestra revisión y revocación simuladas y autoriza una resolución solo desde OWNER", async ({ page, browser }) => {
  const taskUrl = `/dashboard/tasks/${process.env.HTTP_FEEDBACK_TASK_ID}?workspaceId=${process.env.HTTP_FEEDBACK_WORKSPACE_ID}`;
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    await member.goto(taskUrl);
    await expect(member.getByText("Solo hay evidencia declarativa de que el campo es una cadena.", { exact: true })).toBeVisible();
    await expect(member.getByRole("heading", { name: /APPROVED · ronda 1/u })).toBeVisible();
    await expect(member.getByText(/Motivo: AUTHORIZATION_REVOKED/u)).toBeVisible();
    await expect(member.getByRole("button", { name: "Autorizar resolución" })).toHaveCount(0);
  } finally { await member.close(); }
  await login(page, "OWNER");
  await page.goto(taskUrl);
  await expect(page.getByRole("heading", { name: /Consumidor sintético/u })).toBeVisible();
  await expect(page.getByRole("region", { name: "Evidencias compartidas" }).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText(/Turno persistido · Consumidor sintético/u).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /RESOLUTION_PROPOSED/u })).toBeVisible();
  await page.getByRole("button", { name: "Autorizar resolución" }).click();
  await expect(page.getByRole("heading", { name: "catalog-code.wire-type · RESOLVED" })).toBeVisible();
  await expect(page.getByLabel("ID del proyecto objetivo (opcional)")).toBeVisible();
  await page.getByLabel("Descripción de la solicitud").fill("Revisar el impacto de los formatos.");
  await page.getByRole("button", { name: "Proponer plan" }).click();
  await expect(page.getByText(/HYBRID · READY_FOR_APPROVAL/u)).toBeVisible();
  await expect(page.getByLabel("Grafo de dependencias del plan")).toBeVisible();
  await page.getByRole("button", { name: "Aprobar versión" }).click();
  await expect(page.getByText(/HYBRID · APPROVED · Sin iniciar/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pausar entre unidades" })).toHaveCount(0);
});

function runLocal(script: string, args: string[] = []) {
  execFileSync(process.execPath, [require.resolve("tsx/cli"), script, ...args], { stdio: "pipe" });
}

test("muestra el gestor de proveedores sin autenticar ni iniciar IA", async ({ page }) => {
  await login(page, "OWNER");
  const active = await page.request.put("/api/workspace-context", {
    data: { workspaceId: process.env.HTTP_SHARED_WORKSPACE_ID },
  });
  expect(active.status()).toBe(200);
  await page.goto("/dashboard/settings/ai");
  await expect(page.getByRole("heading", { name: "Proveedores y conexiones" })).toBeVisible();
  await expect(page.getByText(/identidad y suscripción: desconocidas/u)).toBeVisible();
  await expect(page.getByRole("region", { name: "Recuperación" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear perfil" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Uso por familia" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Impacto de modelos" })).toBeVisible();
  const recoveryWorkspace = await page.request.put("/api/workspace-context", { data: { workspaceId: process.env.HTTP_FEEDBACK_WORKSPACE_ID } });
  expect(recoveryWorkspace.status()).toBe(200);
  try {
    await page.reload();
    await page.getByRole("button", { name: "Autorizar recuperación individual" }).click();
    await expect(page.getByText(new RegExp(`${process.env.HTTP_PROVIDER_RECOVERY_ID}.*PENDING`, "u"))).toBeVisible();
  } finally {
    const restored = await page.request.put("/api/workspace-context", { data: { workspaceId: process.env.HTTP_SHARED_WORKSPACE_ID } });
    expect(restored.status()).toBe(200);
  }
});

test("consulta la matriz de criterios y reanuda una síntesis provisional como OWNER", async ({ page, browser }) => {
  const url = `/dashboard/tasks/${process.env.HTTP_COMPLETION_TASK_ID}?workspaceId=${process.env.HTTP_FEEDBACK_WORKSPACE_ID}`;
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    await member.goto(url);
    await expect(member.getByText("Síntesis provisional · PAUSED")).toBeVisible();
    await expect(member.getByText(/Demostrar compatibilidad en ejecución.*INSUFFICIENT_EVIDENCE/u)).toBeVisible();
    await expect(member.getByRole("button", { name: "Reanudar ejecución" })).toHaveCount(0);
  } finally { await member.close(); }
  await login(page, "OWNER");
  await page.goto(url);
  await page.getByRole("button", { name: "Reanudar ejecución" }).click();
  await expect(page.getByText(/SEQUENTIAL · APPROVED · PENDING · 2\/4/u)).toBeVisible();
});

async function login(page: Page, role: "OWNER" | "MEMBER") {
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(process.env[`HTTP_${role}_EMAIL`] ?? "");
  await page.getByLabel("Contraseña").fill(process.env[`HTTP_${role}_PASSWORD`] ?? "");
  const [response] = await Promise.all([
    page.waitForResponse((reply) => reply.url().endsWith("/api/auth/sign-in/email")),
    page.getByRole("button", { name: "Ingresar" }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/dashboard/u);
}

test("autoriza por CLI, ejecuta inventario y consulta historial con roles reales", async ({ page, browser }) => {
  const fixture = process.env.ANALYZER_E2E_FIXTURE;
  if (!fixture) throw new Error("Ejecute npm run test:e2e");
  await writeFile(join(fixture, "package.json"), '{"dependencies":{"express":"5.1.0"}}');
  await writeFile(join(fixture, "app.ts"), "export const fixture = true;\n");
  runLocal("scripts/phase-03/register-machine.ts");
  await login(page, "OWNER");
  const workspaceId = process.env.HTTP_SHARED_WORKSPACE_ID ?? "";
  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Nombre del proyecto").fill("Fixture de navegador");
  await page.getByLabel("Ruta local declarada").fill(fixture);
  await page.getByRole("button", { name: "Guardar proyecto" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/(?!new$)[\w-]+$/u);
  const detail = new URL(page.url()).pathname;
  const id = detail.split("/").at(-1) ?? "";
  await expect(page.getByText("NOT_VERIFIED", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Solicitar inventario local" }).click();
  await expect(page.getByText("Aprobación local pendiente")).toBeVisible();
  runLocal("scripts/phase-03/authorize-project.ts", ["--project", id]);
  await page.reload();
  await page.getByRole("button", { name: "Ejecutar inventario local" }).click();
  const executionStatus = page.getByRole("status", { name: "Estado de ejecución" });
  await expect(executionStatus).toHaveText("PENDING");
  runLocal("apps/worker/src/index.ts", ["--once"]);
  await expect(executionStatus).toHaveText("COMPLETED");
  await expect(page.getByText("Express", { exact: true })).toBeVisible();
  await expect(page.getByText("Sin propuestas verificadas.").first()).toBeVisible();
  await page.getByRole("button", { name: "Confirmar clasificación" }).click();
  await expect(page.getByText("Clasificación confirmada para esta versión.")).toBeVisible();
  await page.goto(detail);
  await expect(page.getByRole("link", { name: /Análisis v1/u })).toBeVisible();
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    const [change] = await Promise.all([
      member.waitForResponse((reply) => reply.url().endsWith("/api/workspace-context")
        && reply.request().method() === "PUT"),
      member.getByLabel("Workspace activo").selectOption(workspaceId),
    ]);
    expect(change.status()).toBe(200);
    expect(await change.json()).toMatchObject({ id: workspaceId });
    const current = await member.request.get("/api/workspace-context");
    expect(current.status()).toBe(200);
    expect(await current.json()).toMatchObject({ id: workspaceId, role: "MEMBER" });
    const allowed = await member.request.get(`/api/projects/${id}?workspaceId=${workspaceId}`);
    expect(allowed.status()).toBe(200);
    await member.goto(detail);
    await expect(member.getByRole("heading", { name: "Fixture de navegador" })).toBeVisible();
    await expect(member.getByText(/MEMBER puede consultar/u)).toBeVisible();
    await expect(member.getByRole("button", { name: "Ejecutar inventario local" })).toHaveCount(0);
    await member.getByRole("link", { name: /Análisis v1/u }).click();
    await expect(member.getByRole("heading", { name: "Análisis v1" })).toBeVisible();
    await expect(member.getByText("Express", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Confirmar clasificación" })).toHaveCount(0);
    const forbidden = await member.request.post(`/api/projects/${id}/analyses`, {
      headers: { Origin: "http://127.0.0.1:3001" },
      data: { workspaceId, mode: "LOCAL_INVENTORY" },
    });
    expect(forbidden.status()).toBe(403);
  } finally {
    await member.close();
  }
  // El recorrido visual usa una recomendación controlada con evidencia de
  // ese inventario real. Las recomendaciones históricas están en integración.
  const testUrl = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, undefined);
  expect(process.env.DATABASE_URL).toBe(testUrl);
  const db = createPrismaClient(testUrl);
  try {
    const report = await db.projectAnalysis.findFirstOrThrow({ where: { projectId: id, workspaceId, status: "COMPLETED" } });
    const evidence = await db.projectAnalysisEvidence.findFirstOrThrow({ where: { analysisId: report.id, relativePath: "package.json" } });
    await db.agentRecommendation.create({ data: {
      analysisId: report.id, identifier: "especialista-visual", name: "Especialista recomendado visual", kind: "PRIMARY",
      necessity: "NECESSARY", objective: "Revisar el manifiesto sintético.",
      responsibilities: [], technologies: [], modules: [], evidenceIds: [evidence.id],
      tools: [], minimumPermissions: [], restrictions: [], requiredSkills: [], delegations: [], completionCriteria: [],
    } });
    await page.goto(`${detail}/analyses/${report.id}`);
    await page.getByRole("link", { name: "Revisar y materializar recomendaciones" }).click();
    await page.getByText("Especialista recomendado visual · PRIMARY · ANALYZER_RECOMMENDATION", { exact: true }).click();
    await page.getByRole("button", { name: "Materializar recomendación", exact: true }).click();
    await expect(page.getByText(/Especialista recomendado visual · PRIMARY · ANALYZER_RECOMMENDATION · DRAFT/u)).toBeVisible();
  } finally { await db.$disconnect(); }
});

test("OWNER edita y analiza un ecosistema; MEMBER consulta grafo, evidencia e historial", async ({ page, browser }) => {
  const workspaceId = process.env.HTTP_SHARED_WORKSPACE_ID ?? "";
  const base = "http://127.0.0.1:3001";
  runLocal("scripts/phase-03/register-machine.ts");
  await login(page, "OWNER");
  const registered = await page.request.post("/api/projects", {
    headers: { Origin: base }, data: { workspaceId, name: "Cliente del ecosistema", localPath: "C:\\fixture-ecosystem\\client",
      lifecycleStage: "NEW", architectureTags: [] },
  });
  expect(registered.status()).toBe(201);
  await page.goto("/dashboard/ecosystems");
  await page.getByRole("link", { name: "Crear ecosistema" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Ecosistema visual");
  await page.getByLabel("Slug", { exact: true }).fill("ecosistema-visual");
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ecosistema visual" })).toBeVisible();
  const detail = new URL(page.url()).pathname;
  await page.getByLabel("Proyecto disponible").selectOption({ label: "Cliente del ecosistema" });
  await page.getByRole("button", { name: "Asociar proyecto" }).click();
  await expect(page.locator("#projects").getByRole("link", { name: "Cliente del ecosistema" })).toBeVisible();
  await page.getByLabel("Nombre del sistema").fill("Proveedor visual");
  await page.getByLabel("Categoría", { exact: true }).fill("API");
  await page.getByRole("button", { name: "Registrar sistema externo" }).click();
  const provider = page.getByLabel("Proveedor (destino)");
  await expect(provider.getByRole("option", { name: "Proveedor visual" })).toHaveCount(1);
  await page.getByLabel("Consumidor (origen)").selectOption({ label: "Cliente del ecosistema" });
  await provider.selectOption({ label: "Proveedor visual" });
  await page.locator("#dependencies input[name=type]").fill("HTTP REST");
  await page.getByRole("button", { name: "Declarar relación" }).click();
  await page.getByRole("button", { name: "Confirmar relación" }).click();
  await expect(page.locator("#dependencies h3")).toContainText("CONFIRMED");
  await page.locator("#graph .react-flow__node").filter({ hasText: "Cliente del ecosistema" }).click();
  await expect(page.locator("#graph").getByRole("status")).toContainText("Sin informe individual");
  await page.locator("#impact").getByLabel("Proveedor visual").check();
  await page.getByRole("button", { name: "Solicitar impacto" }).click();
  const state = page.getByRole("status", { name: "Estado del análisis" });
  await expect(state).toHaveText("PENDING");
  runLocal("apps/worker/src/index.ts", ["--once"]);
  await expect(state).toHaveText("PARTIAL");
  await expect(page.getByText("Consumidores directos: Cliente del ecosistema")).toBeVisible();
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    await member.goto(detail);
    await expect(member.locator("#graph .react-flow__node")).toHaveCount(2);
    await member.getByText("Evidencias de la relación").click();
    await expect(member.getByText("Sin evidencia vinculada.")).toBeVisible();
    await expect(member.getByRole("button", { name: "Rechazar relación" })).toHaveCount(0);
    await member.locator("#history").getByRole("link", { name: /IMPACT/ }).click();
    await expect(member.getByRole("heading", { name: "Informe de impacto" })).toBeVisible();
    await expect(member.getByText("Consumidores directos: Cliente del ecosistema")).toBeVisible();
  } finally { await member.close(); }
});

test("OWNER publica especialistas y un equipo versionado; MEMBER consulta el manifiesto", async ({ page, browser }) => {
  const workspaceId = process.env.HTTP_SHARED_WORKSPACE_ID ?? "";
  const base = "http://127.0.0.1:3001";
  await login(page, "OWNER");
  const created = await page.request.post("/api/projects", {
    headers: { Origin: base }, data: { workspaceId, name: "Proyecto de especialistas", localPath: "C:\\fixture-team\\custom",
      lifecycleStage: "NEW", architectureTags: [] },
  });
  expect(created.status()).toBe(201);
  const { id: projectId } = await created.json();
  const team = `/dashboard/agents?workspaceId=${workspaceId}&projectId=${projectId}`;
  const send = async (data: unknown) => {
    const response = await page.request.post(`/api/specialists?workspaceId=${workspaceId}`, { headers: { Origin: base }, data });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const publish = async (definition: { id: string }) => {
    const response = await page.request.get(`/api/specialists?workspaceId=${workspaceId}`);
    const view = await response.json();
    const current = view.definitions.find((row: { id: string }) => row.id === definition.id);
    return send({ action: "publish", definitionId: definition.id, versionId: current.versions[0].id, reviewed: true });
  };
  await page.goto(team);
  await page.getByText("Crear agente", { exact: true }).click();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Crear borrador de agente" }) });
  await form.getByLabel("Identificador", { exact: true }).fill("e2e-primary");
  await form.getByLabel("Nombre", { exact: true }).fill("Especialista visual");
  await form.getByLabel("Instrucciones", { exact: true }).fill("Revisa un ejemplo.");
  await form.getByRole("button", { name: "Crear borrador de agente" }).click();
  await page.getByText(/Especialista visual · PRIMARY · MANUAL · DRAFT/u).click();
  await page.getByText(/Versión 1 · Borrador/u).click();
  await page.getByLabel("Revisé instrucciones, permisos y alcance.").check();
  await page.getByRole("button", { name: "Publicar v1" }).click();
  const pin = page.getByLabel("Agente publicado");
  await expect(pin.getByRole("option", { name: "e2e-primary · v2" })).toHaveCount(1);
  await page.getByRole("button", { name: "Asignar versión de agente" }).click();
  await expect(page.getByText("e2e-primary · PRIMARY · v2 · ENABLED")).toBeVisible();
  const sub = await send({ action: "create", slug: "e2e-sub", kind: "SUBAGENT", content: { name: "Sub visual", instructions: "Revisa." } });
  const subVersion = await publish(sub);
  const subLink = await send({ action: "assign", projectId, definitionId: sub.id, versionId: subVersion.id, enabled: true });
  const ownerView = await (await page.request.get(`/api/specialists?workspaceId=${workspaceId}`)).json();
  const primary = ownerView.assignments.find((row: { projectId: string; id: string }) => row.projectId === projectId && row.id !== subLink.id);
  for (const name of ["skill-alpha", "skill-beta"]) {
    const skill = await send({ action: "create", slug: name, kind: "SKILL", content: { name, description: "Ejemplo", instructions: "Clasifica." } });
    const revision = await publish(skill);
    await send({ action: "skill", projectId, assignmentId: primary.id, definitionId: skill.id, versionId: revision.id, enabled: true });
  }
  await send({ action: "delegate", projectId, fromId: primary.id, toId: subLink.id, enabled: true, purpose: "Revisión" });
  await page.reload();
  await expect(page.getByText(/skill-alpha v2, skill-beta v2|skill-beta v2, skill-alpha v2/u)).toBeVisible();
  await expect(page.getByText(/e2e-primary → e2e-sub/u)).toBeVisible();
  await page.getByRole("button", { name: "Generar manifiesto" }).click();
  await expect(page.getByText(/validación estática histórica/u)).toBeVisible();
  await page.getByText(/validación estática histórica/u).click();
  const [exported] = await Promise.all([
    page.waitForResponse((response) => response.url().includes("/api/specialists/export")),
    page.getByRole("button", { name: "Exportar al sandbox" }).click(),
  ]);
  expect(exported.status()).toBe(200);
  const member = await browser.newPage();
  try {
    await login(member, "MEMBER");
    await member.goto(team);
    await expect(member.getByText("e2e-primary · PRIMARY · v2 · ENABLED")).toBeVisible();
    await expect(member.getByText(/validación estática histórica/u)).toBeVisible();
    await expect(member.getByRole("button", { name: "Generar manifiesto" })).toHaveCount(0);
    await member.goto(`/dashboard/skills?workspaceId=${workspaceId}`);
    await expect(member.getByText(/skill-alpha · SKILL · MANUAL · ACTIVE/u)).toBeVisible();
  } finally { await member.close(); }
});
