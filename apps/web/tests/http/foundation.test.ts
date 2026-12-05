import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

const baseUrl = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3001";
const originHeaders = { Origin: baseUrl, "Content-Type": "application/json" };
let ownerCookie = "";
let memberCookie = "";
let privateWorkspaceId = "";
let projectId = "";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} es obligatoria`);
  return value;
}

function cookieHeader(response: Response): string {
  return response.headers.getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ");
}

async function signIn(email: string, password: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: originHeaders,
    body: JSON.stringify({ email, password, rememberMe: false }),
  });
  expect(response.status).toBe(200);
  return cookieHeader(response);
}

beforeAll(async () => {
  [ownerCookie, memberCookie] = await Promise.all([
    signIn(required("HTTP_OWNER_EMAIL"), required("HTTP_OWNER_PASSWORD")),
    signIn(required("HTTP_MEMBER_EMAIL"), required("HTTP_MEMBER_PASSWORD")),
  ]);
});

describe("fundación HTTP privada", () => {
  it("redirige páginas y rechaza APIs sin sesión", async () => {
    const [page, workspaces, projects, diagnostic] = await Promise.all([
      fetch(`${baseUrl}/dashboard`, { redirect: "manual" }),
      fetch(`${baseUrl}/api/workspaces`),
      fetch(`${baseUrl}/api/projects?workspaceId=x`),
      fetch(`${baseUrl}/api/diagnostics/opencode`),
    ]);
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("/login");
    expect(workspaces.status).toBe(401);
    expect(projects.status).toBe(401);
    expect(diagnostic.status).toBe(401);
  });

  it("mantiene bloqueado el registro público en servidor", async () => {
    const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: originHeaders,
      body: JSON.stringify({
        name: "Intento externo",
        email: `${randomUUID()}@example.test`,
        password: "NoDebeCrearse-12345!",
      }),
    });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: "EMAIL_PASSWORD_SIGN_UP_DISABLED",
    });
  });

  it("rechaza campos privilegiados y crea Workspace con OWNER desde servidor", async () => {
    const privileged = await fetch(`${baseUrl}/api/workspaces`, {
      method: "POST",
      headers: { ...originHeaders, Cookie: ownerCookie },
      body: JSON.stringify({
        name: "Mass assignment",
        role: "OWNER",
        userId: required("HTTP_MEMBER_ID"),
        status: "ARCHIVED",
      }),
    });
    expect(privileged.status).toBe(400);

    const response = await fetch(`${baseUrl}/api/workspaces`, {
      method: "POST",
      headers: { ...originHeaders, Cookie: ownerCookie },
      body: JSON.stringify({
        name: "HTTP Private Universal",
        description: "Creado desde pruebas HTTP",
        category: "CUSTOM_LAB",
      }),
    });
    expect(response.status).toBe(201);
    const workspace = await response.json() as { id: string; category: string };
    privateWorkspaceId = workspace.id;
    expect(workspace.category).toBe("CUSTOM_LAB");
  });

  it("impide IDOR y selección cross-workspace", async () => {
    const [read, select, edit] = await Promise.all([
      fetch(`${baseUrl}/api/workspaces/${privateWorkspaceId}`, {
        headers: { Cookie: memberCookie },
      }),
      fetch(`${baseUrl}/api/workspace-context`, {
        method: "PUT",
        headers: { ...originHeaders, Cookie: memberCookie },
        body: JSON.stringify({ workspaceId: privateWorkspaceId }),
      }),
      fetch(`${baseUrl}/api/workspaces/${privateWorkspaceId}`, {
        method: "PATCH",
        headers: { ...originHeaders, Cookie: memberCookie },
        body: JSON.stringify({ name: "IDOR" }),
      }),
    ]);
    expect(read.status).toBe(404);
    expect(select.status).toBe(404);
    expect(edit.status).toBe(404);
  });

  it("permite lectura MEMBER pero rechaza escritura y escalada", async () => {
    const workspaceId = required("HTTP_SHARED_WORKSPACE_ID");
    const [read, edit, create] = await Promise.all([
      fetch(`${baseUrl}/api/workspaces/${workspaceId}`, {
        headers: { Cookie: memberCookie },
      }),
      fetch(`${baseUrl}/api/workspaces/${workspaceId}`, {
        method: "PATCH",
        headers: { ...originHeaders, Cookie: memberCookie },
        body: JSON.stringify({ name: "Escalada" }),
      }),
      fetch(`${baseUrl}/api/projects`, {
        method: "POST",
        headers: { ...originHeaders, Cookie: memberCookie },
        body: JSON.stringify({
          workspaceId,
          name: "Escalada",
          localPath: "C:\\http\\escalada",
          lifecycleStage: "NEW",
          architectureTags: [],
        }),
      }),
    ]);
    expect(read.status).toBe(200);
    expect(edit.status).toBe(403);
    expect(create.status).toBe(403);
  });

  it("persiste contexto y registra un proyecto universal sin verificar ruta", async () => {
    const workspaceId = required("HTTP_SHARED_WORKSPACE_ID");
    const selected = await fetch(`${baseUrl}/api/workspace-context`, {
      method: "PUT",
      headers: { ...originHeaders, Cookie: ownerCookie },
      body: JSON.stringify({ workspaceId }),
    });
    expect(selected.status).toBe(200);
    const persisted = await fetch(`${baseUrl}/api/workspace-context`, {
      headers: { Cookie: ownerCookie },
    });
    await expect(persisted.json()).resolves.toMatchObject({ id: workspaceId });

    const response = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: { ...originHeaders, Cookie: ownerCookie },
      body: JSON.stringify({
        workspaceId,
        name: "HTTP Unknown Technology",
        description: "Sin Git ni arquitectura obligatoria",
        localPath: "C:\\http-fixtures\\unknown project",
        lifecycleStage: "NEW",
        architectureTags: [],
      }),
    });
    expect(response.status).toBe(201);
    const project = await response.json() as {
      id: string;
      pathVerificationStatus: string;
      analysisStatus: string;
      classificationMode: string;
    };
    projectId = project.id;
    expect(project).toMatchObject({
      pathVerificationStatus: "NOT_VERIFIED",
      analysisStatus: "NOT_ANALYZED",
      classificationMode: "AUTO_DETECT",
    });
  });

  it("protege proyecto cross-workspace, permite lectura MEMBER y bloquea edición MEMBER", async () => {
    const sharedId = required("HTTP_SHARED_WORKSPACE_ID");
    const [crossRead, memberRead, memberEdit] = await Promise.all([
      fetch(`${baseUrl}/api/projects/${projectId}?workspaceId=${privateWorkspaceId}`, {
        headers: { Cookie: ownerCookie },
      }),
      fetch(`${baseUrl}/api/projects/${projectId}?workspaceId=${sharedId}`, {
        headers: { Cookie: memberCookie },
      }),
      fetch(`${baseUrl}/api/projects/${projectId}?workspaceId=${sharedId}`, {
        method: "PATCH",
        headers: { ...originHeaders, Cookie: memberCookie },
        body: JSON.stringify({ name: "Escalada de proyecto" }),
      }),
    ]);
    expect(crossRead.status).toBe(404);
    expect(memberRead.status).toBe(200);
    expect(memberEdit.status).toBe(403);
  });

  it("renderiza métricas, listados y detalle autenticados", async () => {
    const [dashboard, workspaces, projects, detail, settings, diagnostic] =
      await Promise.all([
        fetch(`${baseUrl}/dashboard`, { headers: { Cookie: ownerCookie } }),
        fetch(`${baseUrl}/dashboard/workspaces`, { headers: { Cookie: ownerCookie } }),
        fetch(`${baseUrl}/dashboard/projects`, { headers: { Cookie: ownerCookie } }),
        fetch(`${baseUrl}/dashboard/projects/${projectId}`, { headers: { Cookie: ownerCookie } }),
        fetch(`${baseUrl}/settings`, { headers: { Cookie: ownerCookie } }),
        fetch(`${baseUrl}/api/diagnostics/opencode`, { headers: { Cookie: ownerCookie } }),
      ]);
    expect(dashboard.status).toBe(200);
    expect(await dashboard.text()).toContain("Gestión universal de proyectos");
    expect(workspaces.status).toBe(200);
    expect(projects.status).toBe(200);
    expect(detail.status).toBe(200);
    expect(settings.status).toBe(200);
    expect(diagnostic.status).toBe(200);
  });

  it("archiva lógicamente el proyecto autorizado", async () => {
    const workspaceId = required("HTTP_SHARED_WORKSPACE_ID");
    const response = await fetch(
      `${baseUrl}/api/projects/${projectId}/archive?workspaceId=${workspaceId}`,
      { method: "POST", headers: { Cookie: ownerCookie } },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "ARCHIVED" });
  });

  it("exige sesión y pertenencia al proyecto en las rutas del Analyzer", async () => {
    const collection = `${baseUrl}/api/projects/${projectId}/analyses`;
    const [anonymous, crossWorkspace] = await Promise.all([
      fetch(`${collection}?workspaceId=${required("HTTP_SHARED_WORKSPACE_ID")}`),
      fetch(`${collection}?workspaceId=${privateWorkspaceId}`, { headers: { Cookie: ownerCookie } }),
    ]);
    expect(anonymous.status).toBe(401);
    expect(crossWorkspace.status).toBe(404);
  });

  it("rechaza mutaciones del Analyzer desde otro origen", async () => {
    const response = await fetch(`${baseUrl}/api/projects/${projectId}/access`, {
      method: "POST",
      headers: { ...originHeaders, Origin: "http://other-origin.example.test", Cookie: ownerCookie },
      body: JSON.stringify({ workspaceId: required("HTTP_SHARED_WORKSPACE_ID") }),
    });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: "Origen de solicitud no permitido" });
  });
});

describe("ecosistemas HTTP", () => {
  it("permite la edición OWNER y protege revisión, evidencia e historial", async () => {
    const list = `/api/ecosystems?workspaceId=${required("HTTP_SHARED_WORKSPACE_ID")}`;
    const send = (path: string, body: unknown, cookie = ownerCookie, origin = baseUrl) =>
      fetch(`${baseUrl}${path}`, {
        method: "POST", headers: { ...originHeaders, Origin: origin, Cookie: cookie }, body: JSON.stringify(body),
      });
    const read = (path: string, cookie = memberCookie) => fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie } });
    const fields = { name: "Ecosistema HTTP", slug: "ecosistema-http" };
    expect((await send(list, fields, memberCookie)).status).toBe(403);
    expect((await send(list, fields, ownerCookie, "https://origin.test")).status).toBe(403);
    expect((await send(list, { ...fields, workspaceId: privateWorkspaceId })).status).toBe(400);
    const created = await send(list, fields);
    expect(created.status).toBe(201);
    const path = `/api/ecosystems/${(await created.json()).id}`;
    expect((await read(path)).status).toBe(200);
    const project = await send("/api/projects", { workspaceId: required("HTTP_SHARED_WORKSPACE_ID"),
      name: "Proyecto de Ecosistema HTTP", localPath: "C:\\http-fixtures\\ecosystem", lifecycleStage: "NEW", architectureTags: [] });
    expect(project.status).toBe(201);
    const ecosystemProjectId = (await project.json()).id;
    const associated = await send(path, { action: "associate", projectId: ecosystemProjectId });
    expect(associated.status).toBe(200);
    const consumerId = (await associated.json()).id;
    const registered = await send(path, { action: "registerExternal", data: { name: "Proveedor HTTP", category: "API especial", endpoint: "https://http-fixture.test/" } });
    expect(registered.status).toBe(200);
    const providerId = (await registered.json()).id;
    const relation = { action: "declare", consumerId, providerId, data: { type: "REST", contract: { protocol: "HTTP REST", operation: "GET", path: "/items" } } };
    expect((await send(path, { ...relation, evidence: [{ id: "otra" }] })).status).toBe(400);
    const declared = await send(path, relation);
    expect(declared.status).toBe(200);
    const relationId = (await declared.json()).id;
    const confirm = { action: "review", relationId, review: "CONFIRMED" };
    expect((await send(path, confirm, memberCookie)).status).toBe(403);
    expect((await send(path, confirm)).status).toBe(200);
    expect((await send(path, { ...confirm, review: "REJECTED" })).status).toBe(200);
    const job = await send(path, { action: "analyze", data: { kind: "IMPACT", mode: "LOCAL_INVENTORY", targets: [providerId] } });
    expect(job.status).toBe(200);
    const analysis = `/analyses/${(await job.json()).id}`;
    expect((await read(`${path}${analysis}`)).status).toBe(200);
    const other = await send(`/api/ecosystems?workspaceId=${privateWorkspaceId}`, { name: "Ecosistema ajeno", slug: "ajeno" });
    expect(other.status).toBe(201);
    const otherPath = `/api/ecosystems/${(await other.json()).id}`;
    expect((await read(otherPath)).status).toBe(404);
    expect((await send(otherPath, confirm, memberCookie)).status).toBe(404);
    expect((await read(`${otherPath}${analysis}`, ownerCookie)).status).toBe(404);
    expect((await send(otherPath, { action: "associate", projectId: ecosystemProjectId })).status).toBe(404);
    expect((await send(otherPath, relation)).status).toBe(404);
    const detail = await (await read(path)).json();
    expect(detail.snapshot.edges).toMatchObject([{ consumerId, providerId, review: "REJECTED", evidence: [] }]);
    expect(detail.history).toHaveLength(1);
    expect(detail.revisions).toHaveLength(3);
  });
});

describe("especialistas HTTP", () => {
  it("protege creación, selección de versiones, exportación y lectura entre Workspaces", async () => {
    const path = `/api/specialists?workspaceId=${required("HTTP_SHARED_WORKSPACE_ID")}`;
    const send = (body: unknown, cookie = ownerCookie, url = path) => fetch(`${baseUrl}${url}`, {
      method: "POST", headers: { ...originHeaders, Cookie: cookie }, body: JSON.stringify(body),
    });
    const read = (cookie = memberCookie, url = path) => fetch(`${baseUrl}${url}`, { headers: { Cookie: cookie } });
    expect((await read("")).status).toBe(401);
    const body = { action: "create", slug: "http-reviewer", kind: "PRIMARY", content: { name: "Reviewer HTTP", instructions: "Evalúa texto." } };
    expect((await send(body, memberCookie)).status).toBe(403);
    expect((await send({ ...body, source: "TEMPLATE" })).status).toBe(400);
    expect((await send(body)).status).toBe(200);
    const view = await read();
    expect(view.status).toBe(200);
    const entry = (await view.json()).definitions.find((row: { slug: string }) => row.slug === body.slug);
    const publish = { action: "publish", definitionId: entry.id, versionId: entry.versions[0].id, reviewed: true };
    expect((await send({ ...publish, reviewed: false })).status).toBe(400);
    expect((await send({ ...publish, versionId: "foreign-version" })).status).toBe(404);
    expect((await send(publish)).status).toBe(200);
    expect((await send(publish, ownerCookie, `/api/specialists?workspaceId=${privateWorkspaceId}`)).status).toBe(404);
    expect((await read(memberCookie, `/api/specialists?workspaceId=${privateWorkspaceId}`)).status).toBe(404);
    expect((await send({ projectId: "x", manifestId: "x" }, memberCookie, path.replace("specialists?", "specialists/export?"))).status).toBe(403);
  });
});

it("autoriza tareas y oculta publicaciones reservadas a MEMBER", async () => {
  const path = `/api/tasks?workspaceId=${required("HTTP_SHARED_WORKSPACE_ID")}`;
  const write = (command: unknown, cookie = ownerCookie) => fetch(`${baseUrl}${path}`, {
    method: "POST", headers: { ...originHeaders, Cookie: cookie }, body: JSON.stringify(command),
  });
  expect((await fetch(`${baseUrl}${path}`)).status).toBe(401);
  const create = { action: "create", data: { title: "Colaboración HTTP", objective: "Revisar", criteria: ["Registrar"], pattern: "NETWORK" } };
  expect((await write(create, memberCookie)).status).toBe(403);
  const result = await write(create);
  expect(result.status).toBe(200);
  const { id: taskId } = await result.json();
  const cmd = { action: "publish", taskId, data: { requestKey: "http", kind: "QUESTION", title: "Reservada", content: "Solo OWNER", visibility: "OWNER" } };
  expect((await write({ ...cmd, data: { ...cmd.data, sessionId: "fake" } })).status).toBe(400);
  expect((await write(cmd)).status).toBe(200);
  const read = await fetch(`${baseUrl}${path}&taskId=${taskId}`, { headers: { Cookie: memberCookie } });
  expect(read.status).toBe(200);
  expect((await read.json()).entries).toEqual([]);
  expect((await write({ action: "transition", taskId, status: "COMPLETED" })).status).toBe(409);
});

it("conserva decisiones incompatibles, expone el conflicto y rechaza aprobación sin evaluación", async () => {
  const path = `/api/tasks?workspaceId=${required("HTTP_SHARED_WORKSPACE_ID")}`;
  const post = (body: unknown, cookie = ownerCookie) => fetch(`${baseUrl}${path}`, {
    method: "POST", headers: { ...originHeaders, Cookie: cookie }, body: JSON.stringify(body),
  });
  const created = await post({ action: "create", data: { title: "Conflicto HTTP", objective: "Revisar opciones",
    criteria: ["Comprobar trazabilidad"], pattern: "PARALLEL" } });
  const { id: taskId } = await created.json();
  const responses = await Promise.all(["string", "integer"].map((option) => post({ action: "publish", taskId, data: {
    requestKey: option, kind: "DECISION", title: option, content: `Opción ${option}`, decision: { scopeKey: "wire-type", option },
  } })));
  expect(responses.map(({ status }) => status)).toEqual([200, 200]);
  const detail = await fetch(`${baseUrl}${path}&taskId=${taskId}`, { headers: { Cookie: memberCookie } });
  const data = await detail.json();
  expect(data.entries).toHaveLength(2);
  expect(data.decisions).toHaveLength(1);
  expect(data.conflicts).toHaveLength(1);
  expect(data.conflicts[0].status).toBe("OPEN");
  const resolution = { action: "resolveConflict", taskId, conflictId: data.conflicts[0].id, proposalId: "missing", approve: true };
  expect((await post(resolution, memberCookie)).status).toBe(403);
  expect((await post(resolution)).status).toBe(409);
  expect((await fetch(`${baseUrl}/api/tasks?workspaceId=out-of-scope&taskId=${taskId}`, { headers: { Cookie: ownerCookie } })).status).toBe(404);
});

it("consulta feedback, corrección y revocación, y exige OWNER para autorizar una propuesta evaluada", async () => {
  const workspaceId = required("HTTP_FEEDBACK_WORKSPACE_ID");
  const taskId = required("HTTP_FEEDBACK_TASK_ID");
  const url = `${baseUrl}/api/tasks?workspaceId=${workspaceId}&taskId=${taskId}`;
  const detail = async () => (await fetch(url, { headers: { Cookie: memberCookie } })).json();
  const data = await detail();
  expect(data.task.projects).toHaveLength(2);
  expect(data.evidenceShares).toEqual([]);
  const ownerView = await (await fetch(url, { headers: { Cookie: ownerCookie } })).json();
  expect(ownerView.evidenceShares).toHaveLength(2);
  expect(new Set(ownerView.turns.map(({ projectId }: { projectId: string }) => projectId)).size).toBe(2);
  expect(data.reviews.map(({ status }: { status: string }) => status)).toEqual(expect.arrayContaining(["APPROVED", "BLOCKED"]));
  expect(data.turns).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "CORRECT", status: "COMPLETED" }),
    expect.objectContaining({ kind: "VERIFY", status: "COMPLETED", round: 1 }),
    expect.objectContaining({ kind: "VERIFY", status: "BLOCKED", errorCode: "AUTHORIZATION_REVOKED", resultId: null }),
  ]));
  expect(data.entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "REVIEW_RESULT", payload: expect.objectContaining({ verdict: "CHANGES_REQUESTED" }) }),
  ]));
  const conflict = data.conflicts[0];
  expect(conflict.status).toBe("RESOLUTION_PROPOSED");
  const resolve = (cookie: string) => fetch(url, { method: "POST", headers: { ...originHeaders, Cookie: cookie },
    body: JSON.stringify({ action: "resolveConflict", taskId, conflictId: conflict.id, proposalId: conflict.proposalId, approve: true }) });
  expect((await resolve(memberCookie)).status).toBe(403);
  expect((await resolve(ownerCookie)).status).toBe(200);
  expect((await detail()).conflicts[0].status).toBe("RESOLVED");
});

it("sirve planes al MEMBER y autoriza solo a OWNER para aprobar la versión exacta", async () => {
  const workspaceId = required("HTTP_FEEDBACK_WORKSPACE_ID");
  const taskId = required("HTTP_FEEDBACK_TASK_ID");
  const url = `${baseUrl}/api/orchestration?workspaceId=${workspaceId}&taskId=${taskId}`;
  const post = (cookie: string, command: unknown) => fetch(url, { method: "POST",
    headers: { ...originHeaders, Cookie: cookie }, body: JSON.stringify({ taskId, ...(command as object) }) });
  const proposal = { action: "propose", request: { description: "Contrastar informes del productor y consumidor.",
    strategy: "PARALLEL", budget: 4 } };
  expect((await post(memberCookie, proposal)).status).toBe(403);
  const created = await post(ownerCookie, proposal);
  expect(created.status).toBe(200);
  const plan = await created.json();
  expect(plan.status).toBe("READY_FOR_APPROVAL");
  expect(plan.document.units).toHaveLength(2);
  const approve = { action: "approve", planId: plan.id, digest: plan.digest };
  expect((await post(ownerCookie, { ...approve, digest: "stale" })).status).toBe(409);
  expect((await post(ownerCookie, { ...approve, approvedById: "spoof" })).status).toBe(400);
  expect((await post(ownerCookie, approve)).status).toBe(200);
  expect((await post(memberCookie, { ...approve, action: "pause" })).status).toBe(403);
  expect((await post(ownerCookie, { ...approve, action: "resume" })).status).toBe(409);
  const read = await fetch(url, { headers: { Cookie: memberCookie } });
  expect((await read.json())[0]).toMatchObject({ id: plan.id, status: "APPROVED", executionState: null });
  expect((await fetch(url.replace(workspaceId, "different-workspace"), { headers: { Cookie: memberCookie } })).status).toBe(404);
});

it("expone criterios y síntesis provisional y permite que solo OWNER reanude", async () => {
  const workspaceId = required("HTTP_FEEDBACK_WORKSPACE_ID");
  const taskId = required("HTTP_COMPLETION_TASK_ID");
  const url = `${baseUrl}/api/orchestration?workspaceId=${workspaceId}&taskId=${taskId}`;
  const get = (cookie: string) => fetch(url, { headers: { Cookie: cookie } });
  const [plan] = await (await get(memberCookie)).json();
  expect(plan).toMatchObject({ executionState: "PAUSED", reserved: 2, synthesis: { provisional: true, criteria:
    expect.arrayContaining([expect.objectContaining({ required: true, status: "INSUFFICIENT_EVIDENCE" })]) } });
  const resume = (cookie: string, extra: object = {}) => fetch(url, { method: "POST", headers: { ...originHeaders, Cookie: cookie },
    body: JSON.stringify({ action: "resume", taskId, planId: plan.id, digest: plan.digest, ...extra }) });
  expect((await resume(memberCookie)).status).toBe(403);
  expect((await resume(ownerCookie, { criteria: [] })).status).toBe(400);
  expect((await resume(ownerCookie)).status).toBe(200);
  const [resumed] = await (await get(memberCookie)).json();
  expect(resumed).toMatchObject({ executionState: "PENDING", reserved: 2, accepted: plan.accepted,
    synthesisHistory: [{ value: { outcome: "PAUSED", provisional: true } }] });
  expect((await fetch(url.replace(workspaceId, "different-workspace"), { headers: { Cookie: memberCookie } })).status).toBe(404);
});

it("separa perfiles de Workspace de la recuperación global del motor", async () => {
  const workspaceId = required("HTTP_FEEDBACK_WORKSPACE_ID");
  const url = `${baseUrl}/api/providers?workspaceId=${workspaceId}`;
  const post = (cookie: string, data: object) => fetch(url, { method: "POST",
    headers: { ...originHeaders, Cookie: cookie }, body: JSON.stringify(data) });
  const input = { action: "create", name: "ChatGPT Plus", providerId: "openai", preferredModel: "openai/fixture" };
  expect((await post(memberCookie, input)).status).toBe(403);
  expect((await post(ownerCookie, { action: "resume", machineId: "arbitrary" })).status).toBe(400);
  expect((await post(ownerCookie, { ...input, token: "secret-fixture" })).status).toBe(400);
  const created = await post(ownerCookie, input);
  expect(created.status).toBe(200);
  const profile = await created.json();
  expect((await post(ownerCookie, { action: "select", id: profile.id })).status).toBe(200);
  const read = await fetch(url, { headers: { Cookie: memberCookie } });
  expect(await read.json()).toMatchObject({ engine: "opencode", role: "MEMBER",
    account: { identity: "UNKNOWN", subscription: "UNKNOWN", quota: null },
    profiles: expect.arrayContaining([expect.objectContaining({ id: profile.id, selected: true })]) });
  expect((await fetch(url.replace(workspaceId, "different-workspace"), { headers: { Cookie: memberCookie } })).status).toBe(404);
  // Se usa el mismo Workspace sintético compartido con la vista de feedback.
  expect((await post(ownerCookie, { action: "archive", id: profile.id })).status).toBe(200);
});

it("el OWNER recupera solamente su ejecución de Blackboard y MEMBER consulta el uso", async () => {
  const workspaceId = required("HTTP_FEEDBACK_WORKSPACE_ID");
  const executionId = required("HTTP_PROVIDER_RECOVERY_ID");
  const url = `${baseUrl}/api/providers?workspaceId=${workspaceId}&days=7`;
  const call = (cookie: string, id = executionId) => fetch(url, { method: "POST", headers: { ...originHeaders, Cookie: cookie },
    body: JSON.stringify({ action: "recoverWork", executionId: id }) });
  const view = await (await fetch(url, { headers: { Cookie: memberCookie } })).json();
  expect(view.usage).toMatchObject({ days: 7, families: expect.arrayContaining([expect.objectContaining({ family: "COLLABORATION" })]) });
  expect(view.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ id: executionId, recovery: "WORKSPACE_OWNER", modelRequestCount: 1 })]));
  expect((await call(memberCookie)).status).toBe(403);
  expect((await call(ownerCookie, "not-visible")).status).toBe(404);
  expect(await (await call(ownerCookie)).json()).toEqual({ id: executionId, status: "PENDING" });
  expect(await (await call(ownerCookie)).json()).toEqual({ id: executionId, status: "PENDING" });
});
