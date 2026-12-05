import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { config } from "dotenv";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { assertTestDatabaseUrl, createPrismaClient } from "@multi-agent-platform/database";
import { compileTeam, denyTools, digest } from "@multi-agent-platform/core/specialist-compiler";
import { writeSpecialistSandbox } from "@multi-agent-platform/core/specialist-sandbox";
import { createLocalOnlyFetch, OpenCodeAdapter } from "@multi-agent-platform/opencode-adapter";
import { stopOwnedSession } from "../../apps/worker/src/analysis-runner.js";

const root = resolve(import.meta.dirname, "../..");
config({ path: resolve(root, ".env"), quiet: true, override: false });
if (!process.argv.includes("--confirm") || process.env.MAP_REAL_SPECIALIST_PROBE !== "1")
  throw new Error("Se requiere consentimiento explícito del probe sintético");
const artifacts = resolve(root, "artifacts");
await mkdir(artifacts, { recursive: true });
const budget = { maximumOwnPrompts: 8, ownPrompts: 0, observedDelegations: 0, observedRetries: 0, logsRead: 0, stoppedBy: null as string | null };
const file = (name: string) => resolve(artifacts, `phase-05-${name}.json`);
let previous: unknown;
if (process.argv.includes("--retry-preflight") || process.argv.includes("--retry-catalog")) {
  const saved = JSON.parse(await readFile(file("prompt-budget"), "utf8"));
  if (saved.ownPrompts !== 0 || saved.stoppedBy || saved.status !== "PARTIAL") throw new Error("El probe anterior ya consumió presupuesto");
  await mkdir(resolve(artifacts, process.argv.includes("--retry-catalog") ? ".phase-05-catalog-lock" : ".phase-05-retry-lock"));
  previous = JSON.parse(await readFile(file("opencode-validation"), "utf8"));
} else await writeFile(file("prompt-budget"), JSON.stringify(budget), { flag: "wx" });
const save = (name: string, value: unknown) => writeFile(file(name), `${JSON.stringify(value, null, 2)}\n`);
const db = createPrismaClient(assertTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL));
const primary = "map-project-fixture-specialist";
const child = "map-project-fixture-assistant";
const skill = { slug: "fixture-marker", name: "Etiqueta sintética", description: "Determina la etiqueta de control.",
  instructions: "La etiqueta solicitada en la prueba de control es MAP_SKILL_VERIFIED.", digest: digest("MAP_SKILL_VERIFIED") };
const fixture = compileTeam({ agents: [
  { slug: "fixture-specialist", kind: "PRIMARY", description: "Especialista sintético",
    instructions: "Responde únicamente a la comprobación sintética solicitada.", requested: [], model: null, skills: [skill] },
  { slug: "fixture-assistant", kind: "SUBAGENT", description: "Subagente sintético",
    instructions: "Devuelve únicamente MAP_CHILD_VERIFIED.", requested: [], model: null, skills: [] },
] });
const skillId = `map-${skill.slug}-${skill.digest.slice(0, 10)}`;
const proof: Record<string, unknown> = { status: "PARTIAL", compilerDigest: fixture.digest };
const delegation: Record<string, unknown> = { status: "NOT_EXECUTED" };
let failure: string | null = null;
let engine: OpenCodeAdapter | undefined;
try {
  const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
  const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint), fetch: createLocalOnlyFetch(fetch) });
  engine = await OpenCodeAdapter.connect({ allowedRoots: [resolve(root, "sandbox")] });
  const adapter = engine;
  const deadline = () => ({ signal: AbortSignal.timeout(5000) });
  async function events(sessionID: string) {
    const result = [];
    for await (const event of client.session.log({ sessionID, follow: false }, deadline())) result.push(event.type);
    budget.logsRead++;
    budget.observedRetries += result.filter((event) => event === "session.retry.scheduled").length;
    return result;
  }
  async function prompt(sessionID: string, message: string) {
    if (budget.stoppedBy || budget.ownPrompts >= budget.maximumOwnPrompts) throw new Error("PROBE_LIMIT");
    budget.ownPrompts++;
    await save("prompt-budget", budget);
    return adapter.prompt(sessionID, message, AbortSignal.timeout(75000));
  }
  async function assertFiles(directory: string, files: Record<string, string>) {
    const current = Object.fromEntries(await Promise.all(Object.keys(files).map(async (path) =>
      [path, await readFile(resolve(directory, path), "utf8")] as const)));
    assert.equal(digest(current), digest(files));
  }
  async function discover(directory: string) {
    const location = { directory };
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data } = await client.agent.list({ location }, deadline());
      const matches = data.filter(({ id }) => id === primary || id === child);
      if (matches.length === 2) return matches.map(({ id, mode }) => ({ id, mode }));
      await new Promise((done) => setTimeout(done, 1000));
    }
    throw new Error("AGENT_NOT_RECOGNIZED");
  }
  // Conserva el mismo candado de reclamación y exige que no haya trabajos activos.
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(30303)`;
    const busy = { OR: [{ status: "RUNNING" as const, leaseExpiresAt: { gte: new Date() } }, { activeSessionId: { not: null } }] };
    if (await tx.projectAnalysis.count({ where: busy }) || await tx.ecosystemAnalysis.count({ where: busy })
      || await tx.localMachine.count({ where: { providerPauseCode: { not: null } } })) throw new Error("WORKER_BUSY_OR_PROVIDER_PAUSED");
    const directory = await writeSpecialistSandbox(fixture.files);
    proof.recognized = await discover(directory);
    let selection;
    for (let attempt = 0; attempt < 5; attempt++) {
      try { selection = await adapter.resolveModel(directory); break; }
      catch (error) {
        if ((error as { status?: number }).status || (error as { code?: string }).code !== "MODEL_UNAVAILABLE" || attempt === 4) throw error;
        await new Promise((done) => setTimeout(done, 1500));
      }
    }
    assert(selection);
    proof.model = selection;
    const session = await adapter.createSession(directory, "Fase 05 skill sintética", primary, selection.model);
    proof.sessionId = session.id;
    try {
      const info = await client.session.get({ sessionID: session.id }, deadline());
      assert.equal(info.agent, primary);
      proof.effectiveAgent = info.agent;
      await client.experimental.session.skill({ sessionID: session.id, id: skillId, resume: false }, deadline());
      const result = await prompt(session.id, "Devuelve solo la etiqueta especificada por la skill activada en esta sesión.");
      const observed = await events(session.id);
      const context = await client.session.context({ sessionID: session.id }, deadline());
      const loaded = context.find((message) => message.type === "skill" && message.skill === skillId);
      proof.skill = { id: skillId, activationObserved: Boolean(loaded), messageId: loaded?.id, events: observed,
        responseMatches: result.text.trim() === "MAP_SKILL_VERIFIED" };
      proof.effectiveModel = result.model;
      await assertFiles(directory, fixture.files);
      proof.filesUnchanged = true;
      proof.toolCalls = context.flatMap((message) => message.type === "assistant"
        ? message.content.flatMap((part) => part.type === "tool" ? [part.name] : []) : []);
      proof.status = loaded && result.text.trim() === "MAP_SKILL_VERIFIED"
        && result.model?.id === selection.model.id && result.model.providerID === selection.model.providerID ? "VERIFIED" : "PARTIAL";
    } finally {
      await stopOwnedSession(adapter, session.id);
    }
    const files = { ...fixture.files };
    const controlled = JSON.parse(files[".opencode/opencode.json"]!);
    controlled.agents[primary].permissions = [...denyTools, { action: "subagent", resource: child, effect: "allow" }];
    controlled.experimental = { subagent_depth: 1 };
    files[".opencode/opencode.json"] = `${JSON.stringify(controlled, null, 2)}\n`;
    const delegationDirectory = await writeSpecialistSandbox(files);
    await discover(delegationDirectory);
    const parent = await client.session.create({ title: "Fase 05 delegación sintética",
      location: { directory: delegationDirectory }, agent: primary, model: selection.model,
      permissions: controlled.agents[primary].permissions }, deadline());
    delegation.parentSessionId = parent.id;
    delegation.permissions = { parent: controlled.agents[primary].permissions, child: denyTools };
    const children = new Set<string>();
    async function inspect() {
      const context = await client.session.context({ sessionID: parent.id }, deadline());
      for (const message of context) {
        if (message.type === "assistant") for (const part of message.content) {
          if (part.type === "tool" && part.name === "subagent") {
            const state = part.state as { metadata?: { sessionID?: string } };
            if (state.metadata?.sessionID) children.add(state.metadata.sessionID);
          }
        }
        if (message.type === "synthetic" && message.metadata?.source === "subagent" && typeof message.metadata.childID === "string")
          children.add(message.metadata.childID);
      }
      return context;
    }
    try {
      await prompt(parent.id, `Lanza exactamente una llamada a la herramienta subagent para ${child}. Encárgale devolver su etiqueta de control. No uses otras herramientas ni lances más hijos.`);
      const until = Date.now() + 15000;
      let observed = await inspect();
      while (Date.now() < until && !observed.some((message) => message.type === "synthetic"
        && message.metadata?.source === "subagent" && message.metadata.state === "completed")) {
        await new Promise((done) => setTimeout(done, 400));
        observed = await inspect();
      }
      const verified = [];
      for (const sessionID of children) {
        const info = await client.session.get({ sessionID }, deadline());
        if (info.parentID !== parent.id || info.agent !== child) continue;
        const messages = await client.session.context({ sessionID }, deadline());
        const text = messages.flatMap((message) => message.type === "assistant"
          ? message.content.flatMap((part) => part.type === "text" ? [part.text] : []) : []).join("").trim();
        verified.push({ sessionID, parentID: info.parentID, agent: info.agent, responseMatches: text === "MAP_CHILD_VERIFIED",
          events: await events(sessionID), model: info.model });
      }
      budget.observedDelegations = verified.length;
      delegation.children = verified;
      delegation.toolObserved = observed.some((message) => message.type === "assistant"
        && message.content.some((part) => part.type === "tool" && part.name === "subagent"));
      delegation.events = await events(parent.id);
      delegation.status = verified.length === 1 && verified[0]?.responseMatches ? "VERIFIED" : "PARTIAL";
      await assertFiles(delegationDirectory, files);
      delegation.filesUnchanged = true;
      proof.sandbox = relative(root, directory);
    } finally {
      await inspect().catch(() => []);
      for (const sessionID of children) {
        const info = await client.session.get({ sessionID }, deadline());
        if (info.parentID === parent.id) await stopOwnedSession(adapter, sessionID);
      }
      await stopOwnedSession(adapter, parent.id);
    }
  }, { timeout: 190000 });
} catch (error) {
  const code = (error as { status?: number })?.status;
  if (code === 401 || code === 429) budget.stoppedBy = String(code);
  failure = error instanceof Error ? error.name : "UNKNOWN_ERROR";
  const message = error instanceof Error ? error.message : "";
  if (/^[A-Z_]+$/u.test(message)) failure = message;
  proof.failure = failure;
  process.exitCode = 1;
} finally {
  await save("opencode-validation", { ...proof, delegation, ...(previous ? { previousAttempt: previous } : {}) });
  await save("prompt-budget", { ...budget, maximumConcurrentParents: 1,
    status: failure ? "PARTIAL" : "COMPLETED", limitation: "Los eventos observados no cuentan las solicitudes internas no observables." });
  await db.$disconnect();
  await engine?.close();
  console.log(JSON.stringify({ status: proof.status, delegation: delegation.status, budget, failure }));
}
