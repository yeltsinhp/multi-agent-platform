"use client";

import { useState } from "react";
import type { getTask, listTasks } from "@/lib/server/collaboration";
import { kinds, patterns } from "@/lib/server/collaboration-protocol";
import { EcosystemForm, TextInput } from "./ecosystem-form";

const lines = (value: FormDataEntryValue | null) => String(value ?? "").split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
const path = (workspaceId: string) => `/api/tasks?workspaceId=${encodeURIComponent(workspaceId)}`;

export function TaskCreate({ workspaceId, data }: { workspaceId: string; data: Awaited<ReturnType<typeof listTasks>> }) {
  return <EcosystemForm endpoint={path(workspaceId)} submit="Crear tarea"
    navigate={({ id }) => `/dashboard/tasks/${id}?workspaceId=${workspaceId}`}
    payload={(form) => ({ action: "create", data: {
      title: form.get("title"), objective: form.get("objective"), criteria: lines(form.get("criteria")),
      constraints: lines(form.get("constraints")), pattern: form.get("pattern"),
      projectIds: form.getAll("projects"), ecosystemId: form.get("ecosystem") || undefined,
    } })}>
    <TextInput label="Título" name="title" required />
    <TextInput label="Objetivo" name="objective" required />
    <label className="block">Criterios (uno por línea)<textarea className="block w-full border" name="criteria" required /></label>
    <label className="block">Restricciones<textarea className="block w-full border" name="constraints" /></label>
    <label className="block">Patrón <select name="pattern">{patterns.map((p) => <option key={p}>{p}</option>)}</select></label>
    <label className="block">Ecosistema <select name="ecosystem"><option value="">Sin ecosistema</option>
      {data.ecosystems.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <fieldset><legend>Proyectos autorizados</legend>{data.projects.map((project) =>
      <label className="block" key={project.id}><input type="checkbox" name="projects" value={project.id} /> {project.name}</label>)}</fieldset>
  </EcosystemForm>;
}

export function TaskBoard({ data }: { data: Awaited<ReturnType<typeof getTask>> }) {
  const { task, entries } = data;
  const [assignment, setAssignment] = useState("");
  const [visibility, setVisibility] = useState("SHARED");
  const [filter, setFilter] = useState("");
  const endpoint = path(task.workspaceId);
  const participants = task.projects.flatMap((p) => p.participants);
  const picked = data.assignments.find(({ id }) => id === assignment);
  const allowed = data.role === "OWNER" && !task.blackboard?.closedAt;
  const publicationLabel = (id: string | null) => {
    const entry = entries.find((entry) => entry.id === id);
    return entry ? `#${entry.sequence} · ${entry.kind}` : "—";
  };
  const decisions = entries.filter(({ kind, payload }) => ["DECISION", "PROPOSAL"].includes(kind)
    && typeof payload === "object" && payload !== null && "decision" in payload);
  const states: Record<string, string[]> = { DRAFT: ["READY", "CANCELLED", "ARCHIVED"], READY: ["IN_REVIEW", "BLOCKED", "CANCELLED", "ARCHIVED"],
    IN_REVIEW: ["READY", "BLOCKED", "COMPLETED", "CANCELLED"], BLOCKED: ["READY", "CANCELLED", "ARCHIVED"],
    COMPLETED: ["ARCHIVED"], CANCELLED: ["ARCHIVED"], ARCHIVED: [] };
  return <div className="space-y-5">
    <h1 className="text-3xl font-semibold">{task.title}</h1>
    <p>{task.pattern} · {task.status} · revisión {task.blackboard?.revision}</p>
    <p>{task.objective}</p>
    <h2 className="font-semibold">Criterios de aceptación</h2>
    <ul>{task.criteria.map((item, i) => <li key={i}>{item}</li>)}</ul>
    {task.constraints.length > 0 && <p>Restricciones: {task.constraints.join(" · ")}</p>}
    <p>Ecosistema: {task.ecosystem?.name ?? "Ninguno"}</p>
    <h2 className="font-semibold">Participantes y proyectos</h2>
    {task.projects.map((scope) => <section key={scope.projectId}><h3>{scope.project.name} · {scope.project.status}</h3>
      <ul>{scope.participants.map((p) => <li key={p.id}>
        {String((p.snapshot as { slug?: string }).slug)} · v{String((p.snapshot as { version?: number }).version)} · {p.role}
        {p.withdrawnAt ? " · Retirado" : allowed && <EcosystemForm endpoint={endpoint} compact submit="Retirar participante"
          payload={() => ({ action: "withdrawParticipant", taskId: task.id, participantId: p.id })} />}
      </li>)}</ul></section>)}
    {allowed && task.status === "DRAFT" && data.assignments.length > 0 &&
      <EcosystemForm endpoint={endpoint} submit="Incorporar participante" payload={(form) => ({
        action: "participant", taskId: task.id, assignmentId: assignment, role: form.get("role"), manifestId: form.get("manifest"),
      })}>
        <label>Asignación <select required value={assignment} onChange={(e) => setAssignment(e.target.value)}>
          <option value="">Selecciona</option>{data.assignments.map((a) => <option key={a.id} value={a.id}>{a.version.definition.slug} v{a.version.version}</option>)}
        </select></label>
        <label> Manifiesto <select required name="manifest"><option value="">Selecciona</option>
          {data.manifests.filter(({ projectId }) => projectId === picked?.projectId).map((m) => <option key={m.id} value={m.id}>{m.digest.slice(0, 12)}</option>)}</select></label>
        <label> Rol <select name="role"><option>SPECIALIST</option><option>VERIFIER</option><option>LEAD</option></select></label>
      </EcosystemForm>}
    {data.role === "OWNER" && !!states[task.status]?.length && <EcosystemForm endpoint={endpoint} submit="Cambiar estado"
      payload={(form) => ({ action: "transition", taskId: task.id, status: form.get("status"), decisionId: form.get("decision") || undefined })}>
      <label>Estado <select name="status">{states[task.status]?.map((s) => <option key={s}>{s}</option>)}</select></label>
      <label> Decisión al completar <select name="decision"><option value="">Selecciona si aplica</option>
        {entries.filter(({ kind }) => kind === "DECISION").map((item) => <option key={item.id} value={item.id}>#{item.sequence}</option>)}</select></label>
    </EcosystemForm>}
    <h2 className="text-xl font-semibold">Blackboard</h2>
    <p>Colaboración registrada; crear una tarea o publicar un mensaje no inicia agentes.</p>
    {allowed && <EcosystemForm endpoint={endpoint} submit="Publicar en Blackboard" payload={(form) => ({
      action: "publish", taskId: task.id, data: { requestKey: crypto.randomUUID(), kind: form.get("kind"), title: form.get("title"),
         content: form.get("content"), visibility, recipients: form.getAll("recipients"), replyToId: form.get("reply") || undefined,
         ...(form.get("scopeKey") || form.get("option") ? { decision: { scopeKey: form.get("scopeKey"), option: form.get("option") } } : {}) },
    })}>
      <TextInput label="Título de publicación" name="title" required />
      <label className="block">Contenido<textarea name="content" className="block w-full border" required /></label>
      <label>Tipo <select name="kind" aria-label="Tipo">{kinds.filter((kind) => kind !== "REVIEW_RESULT" && kind !== "EVIDENCE").map((kind) => <option key={kind}>{kind}</option>)}</select></label>
      <label> Visibilidad <select value={visibility} onChange={(e) => setVisibility(e.target.value)}><option>SHARED</option><option>DIRECTED</option><option>OWNER</option></select></label>
      {visibility === "DIRECTED" && participants.map((item) => <label className="block" key={item.id}>
        <input type="checkbox" name="recipients" value={item.id} /> {String((item.snapshot as { slug?: string }).slug)}
      </label>)}
      <label> Responde a <select name="reply"><option value="">Sin referencia</option>
        {entries.map((item) => <option key={item.id} value={item.id}>#{item.sequence} · {item.kind}</option>)}</select></label>
      <TextInput label="Clave exclusiva (opcional)" name="scopeKey" />
      <TextInput label="Opción de decisión (opcional)" name="option" />
    </EcosystemForm>}
    <label>Filtrar timeline <select value={filter} onChange={(e) => setFilter(e.target.value)}>
      <option value="">Todas las publicaciones</option>{kinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
    {entries.length === 0 && <p>Sin publicaciones visibles.</p>}
    {entries.filter(({ kind }) => !filter || kind === filter).map((entry) => {
      const item = entry.payload as { title: string; content: string };
      return <article className="rounded border p-3" key={entry.id}>
        <h3 className="font-semibold">#{entry.sequence} · {entry.kind} · {item.title}</h3>
        <p className="whitespace-pre-wrap">{item.content}</p>
        <p>{entry.authorType} · {entry.authorId} · {entry.visibility} · {new Date(entry.createdAt).toISOString()}</p>
        {entry.replyToId && <p>Respuesta a #{entries.find(({ id }) => id === entry.replyToId)?.sequence}</p>}
        <details><summary>Referencias y procedencia</summary><pre className="overflow-auto">{JSON.stringify({
           correlationId: entry.correlationId, evidence: entry.evidence, recipients: entry.recipients, payload: entry.payload,
        }, null, 2)}</pre></details>
      </article>;
    })}
    <h2 className="text-xl font-semibold">Revisiones semánticas</h2>
    {data.role === "OWNER" && <section aria-label="Evidencias compartidas">
      <h3>Evidencias compartidas</h3>
      <ul>{data.evidenceShares.map((share) => <li key={`${share.participantId}-${share.evidenceId}`}>
        {share.evidenceId} · {task.projects.find(({ projectId }) => projectId === share.sourceProjectId)?.project.name} → {share.participantId}
        {" · "}{share.revokedAt ? "Revocada" : "Autorizada"}
        {!share.revokedAt && <EcosystemForm endpoint={endpoint} compact submit="Retirar evidencia compartida"
          payload={() => ({ action: "shareEvidence", taskId: task.id, participantId: share.participantId, evidenceId: share.evidenceId, revoke: true })} />}
      </li>)}</ul>
      {allowed && participants.length > 0 && <EcosystemForm endpoint={endpoint} submit="Autorizar evidencia compartida" payload={(form) => ({
        action: "shareEvidence", taskId: task.id, participantId: form.get("recipient"), evidenceId: form.get("evidenceId"),
      })}>
        <label>Destinatario de evidencia <select required name="recipient">{participants.filter(({ withdrawnAt }) => !withdrawnAt).map((participant) =>
          <option key={participant.id} value={participant.id}>{String((participant.snapshot as { slug?: string }).slug)}</option>)}</select></label>
        <TextInput label="ID de evidencia" name="evidenceId" required />
      </EcosystemForm>}
    </section>}
    {data.reviews.map((review) => <article key={review.id} className="rounded border p-3">
      <h3>Original {publicationLabel(review.originalId)} · {review.status} · ronda {review.round}</h3>
      <ul>{data.turns.filter(({ reviewId }) => reviewId === review.id).map((turn) => <li key={turn.id}>
        {turn.kind === "VERIFY" ? "Revisión" : "Corrección"} · ronda {turn.round} · entrada {publicationLabel(turn.inputId)} · salida {publicationLabel(turn.resultId)}
      </li>)}</ul>
    </article>)}
    <h2 className="text-xl font-semibold">Conflictos de decisión</h2>
    {allowed && decisions.length > 1 && <EcosystemForm endpoint={endpoint} submit="Registrar conflicto" payload={(form) => ({
      action: "registerConflict", taskId: task.id, leftId: form.get("left"), rightId: form.get("right"),
      scopeKey: form.get("conflictScope"), description: form.get("description"),
    })}>
      <TextInput label="Alcance del conflicto" name="conflictScope" required />
      <TextInput label="Incompatibilidad" name="description" required />
      {[["left", "Primera publicación"], ["right", "Segunda publicación"]].map(([name, label]) => <label key={name}>
        {label} <select name={name}>{decisions.map(({ id }) => <option key={id} value={id}>{publicationLabel(id)}</option>)}</select>
      </label>)}
    </EcosystemForm>}
    {data.conflicts.map((item) => <article key={item.id} className="rounded border p-3">
      <h3>{item.scopeKey} · {item.status}</h3>
      <p>{item.description}</p>
      <p>Revisión del conjunto: {item.revision} · Evaluación: {publicationLabel(item.proposalId)}</p>
      <p>Alternativas: {Array.from(new Set([item.leftId, item.rightId, ...((item.revisions as { edges: string[][] }[]).at(-1)?.edges.flat() ?? [])]))
        .map(publicationLabel).join(" / ")}</p>
      {item.revision > 1 && <details><summary>Historial del conflicto</summary><pre>{JSON.stringify(item.revisions, null, 2)}</pre></details>}
      <p>Decisión vigente: {publicationLabel(data.decisions.find(({ scopeKey }) => scopeKey === item.scopeKey)?.entryId ?? null)}</p>
      {allowed && item.status === "RESOLUTION_PROPOSED" && [true, false].map((approve) =>
        <EcosystemForm key={String(approve)} endpoint={endpoint} compact submit={approve ? "Autorizar resolución" : "Rechazar resolución"}
          payload={() => ({ action: "resolveConflict", taskId: task.id, conflictId: item.id, proposalId: item.proposalId, approve })} />)}
    </article>)}
    <h2 className="text-xl font-semibold">Turnos persistidos</h2>
    <ul>{data.turns.map((turn) => <li key={turn.id} className="rounded border p-3">
      <p>{turn.kind} · {turn.status} · intento {turn.attempt ?? "desconocido"} · ronda {turn.round ?? "desconocida"} · {String((participants.find(({ id }) =>
        id === turn.participantId)?.snapshot as { slug?: string } | undefined)?.slug ?? turn.participantId)}</p>
      <p>{turn.source === "NATIVE" ? "Turno persistido" : "Checkpoint histórico"} · {task.projects.find(({ projectId }) =>
        projectId === turn.projectId)?.project.name ?? "Proyecto desconocido"} · versión {turn.versionId ?? "desconocida"}</p>
      <p>Dependencia: {turn.dependencyId ?? "—"} · Resultado: {publicationLabel(turn.resultId)}</p>
      <p>Sesión: {turn.sessionId ?? "—"} · Modelo: {turn.model ? JSON.stringify(turn.model) : "—"}</p>
      {turn.errorCode && <p>Motivo: {turn.errorCode} · Interrupción: {turn.interruption ?? "—"}</p>}
    </li>)}</ul>
    <h2 className="text-xl font-semibold">Ejecuciones controladas</h2>
    {data.executions.length === 0 && <p>Sin ejecuciones.</p>}
    {data.executions.map((execution) => <details key={execution.id}>
      <summary>{execution.status} · {execution.modelRequestCount} reservas · {execution.errorCode ?? ""}</summary>
      {data.role === "OWNER" && ["RUNNING", "PENDING"].includes(execution.status) &&
        <><EcosystemForm endpoint={endpoint} compact submit="Cancelar ejecución" payload={() => ({
          action: "cancelExecution", taskId: task.id, executionId: execution.id,
        })} /><EcosystemForm endpoint={endpoint} compact submit="Revocar consentimiento IA" payload={() => ({
          action: "revokeConsent", taskId: task.id, executionId: execution.id,
        })} /></>}
      <pre className="max-h-72 overflow-auto">{JSON.stringify(execution.checkpoint, null, 2)}</pre>
    </details>)}
  </div>;
}
