"use client";

import { useState } from "react";
import Link from "next/link";
import { EcosystemForm, TextInput } from "./ecosystem-form";
import type { specialistView } from "@/lib/server/specialists";

type View = Awaited<ReturnType<typeof specialistView>>;
type Fields = Record<string, string | string[] | null>;
const keys = ["name", "description", "objective", "instructions", "responsibilities", "restrictions", "category", "license", "changeSummary", "model"] as const;
const caps = ["READ", "SEARCH", "WRITE", "SHELL", "NETWORK", "DELEGATE", "SKILL", "MCP", "TEST"];
function values(form: FormData): Fields {
  return { ...Object.fromEntries(keys.map((key) => [key, form.get(key) || (key === "model" ? null : "")])),
    requested: form.getAll("requested").map(String) };
}
function Editor({ initial }: { initial?: Fields }) {
  return <>
    {keys.filter((key) => !["instructions", "responsibilities", "restrictions"].includes(key)).map((key) =>
      <TextInput key={key} name={key} label={{ name: "Nombre", description: "Descripción", objective: "Objetivo", category: "Categoría",
        license: "Licencia declarada", changeSummary: "Resumen de cambios", model: "Modelo proveedor/id (vacío: heredado)",
        instructions: "", restrictions: "", responsibilities: "" }[key]}
        value={String(initial?.[key] ?? "")} required={key === "name"} />)}
    {(["instructions", "responsibilities", "restrictions"] as const).map((key, index) => <label key={key} className="block">
      {["Instrucciones", "Responsabilidades", "Restricciones y criterios"][index]}
      <textarea name={key} className="block w-full rounded border p-2" defaultValue={String(initial?.[key] ?? "")} />
    </label>)}
    <fieldset><legend>Capacidades solicitadas (efectivas: ninguna)</legend>{caps.map((cap) =>
      <label className="mr-3" key={cap}><input name="requested" type="checkbox" value={cap} defaultChecked={initial?.requested?.includes(cap)} /> {cap}</label>)}</fieldset>
  </>;
}
const select = "ml-2 rounded border bg-background p-1";

export function SpecialistManager({ data, workspaceId, projectId, section, definitionId }: {
  data: View; workspaceId: string; projectId?: string; section: "agents" | "skills"; definitionId?: string;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const endpoint = `/api/specialists?workspaceId=${encodeURIComponent(workspaceId)}`;
  const writable = data.role === "OWNER" && (!projectId || data.projects.some((project) => project.id === projectId && project.status === "ACTIVE"));
  const skills = section === "skills";
  const team = data.assignments.filter((row) => row.projectId === projectId);
  const scope = data.definitions.filter((d) => !projectId || d.projectId === null || d.projectId === projectId);
  const definitions = scope.filter((d) => (d.kind === "SKILL") === skills && (!definitionId || d.id === definitionId)
    && (!filter || ([d.status, d.kind, d.source] as string[]).includes(filter))
    && JSON.stringify([d.slug, (d.versions[0]?.content as Fields | undefined)?.name, (d.versions[0]?.content as Fields | undefined)?.category])
      .toLowerCase().includes(search.toLowerCase()));
  const pins = (forSkills: boolean) => scope.filter((d) => d.status === "ACTIVE" && (d.kind === "SKILL") === forSkills)
    .flatMap((d) => d.versions.filter((v) => v.published).map((v) =>
      <option key={v.id} value={`${d.id}:${v.id}`}>{d.slug} · v{v.version}</option>));
  const selected = team.find(({ id, enabled }) => id === assignmentId && enabled) ?? team.find(({ enabled }) => enabled);
  return <div className="space-y-5">
    {projectId && <section className="space-y-3">
      <h2 className="text-xl font-semibold">Equipo del proyecto</h2>
      <Link className="underline" href={`/dashboard/${skills ? "agents" : "skills"}?workspaceId=${workspaceId}&projectId=${projectId}`}>
        {skills ? "Ver agentes del proyecto" : "Ver skills del proyecto"}
      </Link>
      {team.length === 0 && <p>Sin equipo configurado.</p>}
      {team.map((row) => <article className="rounded border p-3" key={row.id}>
        <strong>{row.version.definition.slug} · {row.version.definition.kind} · v{row.version.version} · {row.enabled ? "ENABLED" : "DISABLED"}</strong>
        <p>Skills fijadas: {row.skills.filter(({ enabled }) => enabled).map(({ version }) => `${version.definition.slug} v${version.version}`).join(", ") || "Ninguna"}</p>
        {writable && <EcosystemForm endpoint={endpoint} compact submit={row.enabled ? "Retirar del equipo" : "Habilitar asignación"}
          payload={() => ({ action: "assign", projectId, definitionId: row.definitionId, versionId: row.versionId, enabled: !row.enabled })} />}
        {writable && row.skills.filter(({ enabled }) => enabled).map((link) => <EcosystemForm key={link.id} endpoint={endpoint} compact
          submit={`Retirar ${link.version.definition.slug}`} payload={() => ({ action: "skill", projectId, assignmentId: row.id,
            definitionId: link.definitionId, versionId: link.versionId, enabled: false })} />)}
      </article>)}
      {writable && pins(false).length > 0 && <EcosystemForm endpoint={endpoint} submit="Asignar versión de agente"
        payload={(form) => { const [definitionId, versionId] = String(form.get("pin")).split(":"); return { action: "assign", projectId, definitionId, versionId, enabled: true }; }}>
        <label>Agente publicado<select className={select} name="pin">{pins(false)}</select></label>
      </EcosystemForm>}
      {writable && selected && pins(true).length > 0 && <EcosystemForm endpoint={endpoint} submit="Asignar versión de skill"
        payload={(form) => { const [definitionId, versionId] = String(form.get("pin")).split(":"); return { action: "skill", projectId,
          assignmentId: selected.id, definitionId, versionId, enabled: true, position: Number(form.get("position")) }; }}>
        <label>Agente del equipo<select className={select} value={selected.id} onChange={(e) => setAssignmentId(e.target.value)}>
          {team.filter(({ enabled }) => enabled).map((row) => <option key={row.id} value={row.id}>{row.version.definition.slug}</option>)}
        </select></label>
        <label>Skill publicada<select className={select} name="pin">{pins(true)}</select></label>
        <TextInput name="position" label="Posición" value="0" />
      </EcosystemForm>}
      <h3 className="font-semibold">Delegaciones declarativas</h3>
      {data.delegations.filter((row) => row.projectId === projectId).map((row) => <div key={row.id}>
        {team.find(({ id }) => id === row.fromId)?.version.definition.slug} → {team.find(({ id }) => id === row.toId)?.version.definition.slug} · {row.enabled ? "ENABLED" : "DISABLED"} · {row.purpose}
        {writable && row.enabled && <EcosystemForm endpoint={endpoint} compact submit="Retirar delegación"
          payload={() => ({ action: "delegate", projectId, fromId: row.fromId, toId: row.toId, purpose: row.purpose, enabled: false })} />}
      </div>)}
      {writable && team.filter(({ enabled }) => enabled).length > 1 && <EcosystemForm endpoint={endpoint} submit="Configurar delegación"
        payload={(form) => ({ action: "delegate", projectId, fromId: form.get("fromId"), toId: form.get("toId"),
          purpose: form.get("purpose"), restrictions: form.get("restrictions"), enabled: true })}>
        {[["fromId", "Delegador"], ["toId", "Subagente destinatario"]].map(([name, label]) => <label className="block" key={name}>{label}
          <select name={name} className={select}>{team.filter((row) => row.enabled && (name === "fromId" || row.version.definition.kind !== "PRIMARY"))
            .map((row) => <option key={row.id} value={row.id}>{row.version.definition.slug}</option>)}</select></label>)}
        <TextInput label="Propósito de delegación" name="purpose" /><TextInput label="Restricciones de delegación" name="restrictions" />
      </EcosystemForm>}
      {writable && <EcosystemForm compact endpoint={endpoint} submit="Generar manifiesto" payload={() => ({ action: "manifest", projectId })} />}
      {data.manifests.map((manifest) => <details key={manifest.id}><summary>Manifiesto · {manifest.digest} · validación estática histórica: {manifest.validation}</summary>
        {writable && manifest.validation === "VALID" && <EcosystemForm endpoint={endpoint.replace("/api/specialists?", "/api/specialists/export?")} submit="Exportar al sandbox"
          compact payload={() => ({ manifestId: manifest.id, projectId })} />}
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap">{JSON.stringify(manifest.document, null, 2)}</pre>
      </details>)}
      <h2 className="text-xl font-semibold">Recomendaciones y detecciones</h2>
      {data.analysis?.outdated && <p role="status">Informe desactualizado.</p>}
      {!data.analysis?.entries.length && <p>No hay recomendaciones ni indicadores en el informe seleccionado.</p>}
      {data.analysis?.entries.map((entry) => <details key={entry.reference}><summary>{entry.content.name} · {entry.kind} · {entry.source}</summary>
        <p>{entry.content.description}</p><ul>{entry.evidence.map((ref) => <li key={ref.id}>{ref.relativePath} · {ref.digest}</li>)}</ul>
        {writable && !data.analysis?.outdated && <EcosystemForm endpoint={endpoint} submit="Materializar recomendación"
          payload={(form) => ({ action: "materialize", projectId, analysisId: data.analysis?.id,
            items: [{ reference: entry.reference, slug: form.get("slug") || undefined, reuseId: form.get("reuseId") || undefined,
              content: values(form) }] })}>
          <TextInput label="Identificador de la propuesta" name="slug" value={entry.slug} />
          <label>Reutilizar definición<select name="reuseId" className={select}><option value="">Crear borrador</option>
            {scope.filter((d) => d.kind === entry.kind && d.status !== "ARCHIVED").map((d) => <option key={d.id} value={d.id}>{d.slug}</option>)}
          </select></label>
          <Editor initial={entry.content} />
        </EcosystemForm>}
      </details>)}
      {writable && data.analysis && !data.analysis.outdated && data.analysis.entries.length > 1 &&
        <EcosystemForm endpoint={endpoint} submit="Materializar selección" payload={(form) => ({ action: "materialize", projectId,
          analysisId: data.analysis?.id, items: form.getAll("reference").map((reference) => ({ reference })) })}>
          {data.analysis.entries.map((entry) => <label key={entry.reference} className="block">
            <input type="checkbox" name="reference" value={entry.reference} /> {entry.content.name}
          </label>)}
        </EcosystemForm>}
    </section>}
    <h2 className="text-xl font-semibold">{skills ? "Biblioteca de skills" : "Definiciones de agentes"}</h2>
    <label>Buscar <input aria-label="Buscar especialistas" className={select} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
    <label> Filtro <select className={select} value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">Todos</option>
      {["DRAFT", "ACTIVE", "DISABLED", "ARCHIVED", "MANUAL", "IMPORTED", "ANALYZER_RECOMMENDATION", "EXISTING_PROJECT",
        ...(!skills ? ["PRIMARY", "SUBAGENT", "BOTH"] : [])].map((status) => <option key={status}>{status}</option>)}
    </select></label>
    {definitions.length === 0 && <p>Sin definiciones para este filtro.</p>}
    {definitions.map((d) => { const latest = d.versions[0]; const initial = latest?.content as Fields | undefined; return <details className="rounded border p-3" key={d.id}>
      <summary>{initial?.name ?? d.slug} · {d.kind} · {d.source} · {d.status} · v{latest?.version} · {initial?.model ?? "Heredado"}</summary>
      <p>{initial?.description} · {initial?.category} · {d.projectId ? data.projects.find(({ id }) => id === d.projectId)?.name : "Workspace"}</p>
      <p>{skills ? `Usos activos: ${data.assignments.filter((a) => a.enabled && a.skills.some((s) => s.enabled && s.definitionId === d.id)).length}`
        : `Proyectos: ${data.assignments.filter((a) => a.enabled && a.definitionId === d.id).map((a) => data.projects.find(({ id }) => id === a.projectId)?.name).join(", ") || "Ninguno"}`}</p>
      <p>Permisos efectivos: ninguno. La revisión de contenido no otorga acceso.</p>
      {!skills && <p>Modelo {initial?.model ? "explícito de esta versión" : "heredado del motor"}. Consulte el{" "}
        <Link className="underline" href="/dashboard/settings/ai">catálogo y su fecha de observación</Link>. El Worker revalida el modelo al ejecutar.</p>}
      <p>Validación: {d.versions.some(({ published }) => published) ? "revisión de publicación; consultar validación del manifiesto" : "NOT_VALIDATED"}</p>
      {d.versions.map((v) => <details key={v.id}><summary>Versión {v.version} · {v.published ? "Publicada" : "Borrador"} · {v.digest}</summary>
        {v.warnings.length > 0 && <ul>{v.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <pre className="whitespace-pre-wrap">{JSON.stringify(v.content, null, 2)}</pre>
        {writable && d.status !== "ARCHIVED" && !v.published && <EcosystemForm endpoint={endpoint} submit={`Publicar v${v.version}`} compact
          payload={() => ({ action: "publish", definitionId: d.id, versionId: v.id, reviewed: true })}>
          <label><input type="checkbox" required /> Revisé instrucciones, permisos y alcance.</label>
        </EcosystemForm>}
        {writable && d.status !== "ARCHIVED" && <EcosystemForm endpoint={endpoint} submit={`Restaurar v${v.version} como borrador`} compact
          payload={() => ({ action: "restore", definitionId: d.id, versionId: v.id })} />}
        {writable && <EcosystemForm endpoint={endpoint} submit={`Duplicar v${v.version}`} compact
          payload={(form) => ({ action: "duplicate", definitionId: d.id, versionId: v.id, slug: form.get("slug") })}>
          <TextInput label="Identificador de la copia" name="slug" required />
        </EcosystemForm>}
      </details>)}
      {writable && d.status !== "ARCHIVED" && <>
        <details><summary>Guardar nueva versión borrador</summary>
          <EcosystemForm endpoint={endpoint} submit="Guardar borrador" payload={(form) => ({ action: "draft", definitionId: d.id, content: values(form) })}>
            {initial ? <Editor initial={initial} /> : <Editor />}
          </EcosystemForm>
        </details>
        {(["ACTIVE", "DISABLED", "ARCHIVED"] as const).filter((status) => status !== d.status && (status !== "ACTIVE" || d.versions.some(({ published }) => published)))
          .map((status) => <EcosystemForm key={status} endpoint={endpoint} submit={{ ACTIVE: "Habilitar", DISABLED: "Deshabilitar", ARCHIVED: "Archivar" }[status]}
            compact payload={() => ({ action: "status", definitionId: d.id, status })} />)}
      </>}
    </details>; })}
    {writable && !definitionId && <details><summary>{skills ? "Crear skill" : "Crear agente"}</summary>
      <EcosystemForm endpoint={endpoint} submit={skills ? "Crear borrador de skill" : "Crear borrador de agente"}
        payload={(form) => ({ action: "create", slug: form.get("slug"), kind: skills ? "SKILL" : form.get("kind"),
          projectId: form.get("scope") || undefined, content: values(form) })}>
        <TextInput label="Identificador" name="slug" required />
        {!skills && <label>Tipo<select className={select} name="kind"><option>PRIMARY</option><option>SUBAGENT</option><option>BOTH</option></select></label>}
        <label>Alcance<select className={select} name="scope" defaultValue={projectId ?? ""}><option value="">Workspace</option>
          {data.projects.filter(({ status }) => status === "ACTIVE").map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        <Editor />
      </EcosystemForm>
    </details>}
    {writable && skills && <details><summary>Importar SKILL.md proporcionado</summary>
      <EcosystemForm endpoint={endpoint} submit="Importar como borrador"
        payload={(form) => ({ action: "importSkill", slug: form.get("slug"), reference: form.get("reference"),
          revision: form.get("revision"), markdown: form.get("markdown"), projectId })}>
        <TextInput label="Identificador importado" name="slug" required /><TextInput label="Referencia HTTPS" name="reference" required />
        <TextInput label="Revisión declarada" name="revision" /><label className="block">Contenido SKILL.md<textarea className="block w-full border" name="markdown" required /></label>
      </EcosystemForm>
    </details>}
  </div>;
}
