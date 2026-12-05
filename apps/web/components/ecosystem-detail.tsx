"use client";

import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { impactResult, contract } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import type { getEcosystem } from "@/lib/server/ecosystems";
import { EcosystemFields, EcosystemForm, TextInput } from "./ecosystem-form";
import { EcosystemGraph, relationStatus } from "./ecosystem-graph";

type Detail = Awaited<ReturnType<typeof getEcosystem>>;
type Relation = Detail["snapshot"]["edges"][number];
const selectStyle = "ml-2 rounded border bg-background px-2 py-1";

function SystemFields({ system }: { system?: NonNullable<Detail["systems"][number]["external"]> }) {
  return <>
    <TextInput label="Nombre del sistema" name="name" value={system?.name} required />
    <TextInput label="Categoría" name="category" value={system?.category} required />
    <TextInput label="Descripción" name="description" value={system?.description ?? ""} />
    <TextInput label="Origen HTTP(S) opcional" name="endpoint" value={system?.sanitizedEndpoint ?? ""} />
  </>;
}

function RelationFields({ relation }: { relation?: Relation }) {
  return <>
    <TextInput label="Tipo de dependencia" name="type" value={relation?.type} required />
    <TextInput label="Alcance (runtime, build u otro)" name="scope" value={relation?.scope ?? ""} />
    <TextInput label="Descripción de relación" name="description" value={relation?.description} />
    <fieldset className="space-y-2 p-2"><legend>Contrato declarado (opcional)</legend>
      <TextInput label="Protocolo" name="protocol" value={relation?.contract?.protocol} />
      <TextInput label="Operación" name="operation" value={relation?.contract?.operation} />
      <TextInput label="Ruta" name="path" value={relation?.contract?.path} />
      <TextInput label="Solicitud" name="request" value={relation?.contract?.request} />
      <TextInput label="Respuesta" name="response" value={relation?.contract?.response} />
      <TextInput label="Versión" name="version" value={relation?.contract?.version} />
    </fieldset>
  </>;
}

function relationData(form: FormData) {
  const details = Object.fromEntries(["protocol", "operation", "path", "request", "response", "version"]
    .flatMap((key) => form.get(key) ? [[key, form.get(key)]] : []));
  return {
    type: form.get("type"), scope: form.get("scope") || undefined, description: form.get("description"),
    contract: Object.keys(details).length ? details : undefined,
  };
}

function AnalyzeForm({ endpoint, id, nodes, kind }: { endpoint: string; id: string; nodes: Detail["snapshot"]["nodes"]; kind: "GRAPH" | "IMPACT" }) {
  const [model, setModel] = useState(false);
  return <EcosystemForm endpoint={endpoint} submit={kind === "IMPACT" ? "Solicitar impacto" : "Solicitar análisis"}
    navigate={({ id: analysisId }) => `/dashboard/ecosystems/${id}/analyses/${analysisId}`}
    payload={(form) => ({ action: "analyze", data: {
      kind, mode: form.get("mode"), scope: form.get("scope"), targets: form.getAll("targets"),
      change: form.get("change") ?? "", consent: form.has("consent"),
    } })}>
    {kind === "IMPACT" && <>
      <fieldset><legend>Nodos objetivo del cambio</legend>
        {nodes.filter(({ archived }) => !archived).map(({ id, name }) => <label className="mr-3 inline-flex items-center gap-1" key={id}>
          <input type="checkbox" name="targets" value={id} /> {name}
        </label>)}
      </fieldset>
      <TextInput name="change" label="Cambio hipotético (opcional)" />
    </>}
    <label>Modo <select name="mode" className={selectStyle} onChange={(event) => setModel(event.target.value === "INTELLIGENT")}>
      <option value="LOCAL_INVENTORY">Determinista</option><option value="INTELLIGENT">Inteligente</option>
    </select></label>
    <label> Alcance <select name="scope" className={selectStyle}>
      <option value="CONFIRMED">Confirmado por OWNER</option><option value="EXPANDED">Ampliado con relaciones candidatas</option>
    </select></label>
    {model && <label className="block"><input type="checkbox" name="consent" required /> Autorizo enviar al proveedor datos mínimos de informes sintéticos y la descripción del cambio, si aplica.</label>}
  </EcosystemForm>;
}

const resultSchema = z.object({
  impact: z.array(z.object({
    origin: z.string(), direct: z.array(z.object({ id: z.string(), distance: z.number(), path: z.array(z.string()) })),
    transitive: z.array(z.object({ id: z.string(), distance: z.number(), path: z.array(z.string()) })),
    unrelated: z.array(z.string()),
  })),
  limitations: z.array(z.string()),
  missingReports: z.array(z.string()).default([]),
  impactContracts: z.array(z.object({ consumerId: z.string(), providerId: z.string(),
    contract, evidence: z.array(z.object({ id: z.string(), file: z.string().nullable(), limitation: z.string() })) })).default([]),
  intelligence: z.object({ impact: impactResult.optional() }).nullable().optional(),
});

export function EcosystemResult({ result, snapshot }: { result: unknown; snapshot: Detail["snapshot"] }) {
  const parsed = resultSchema.safeParse(result);
  if (!parsed.success) return null;
  const name = (id: string) => snapshot.nodes.find((node) => node.id === id)?.name ?? id;
  return <div className="space-y-3">
    {parsed.data.impact.map((target) => <section key={target.origin} className="space-y-2">
      <h3 className="font-semibold">Objetivo: {name(target.origin)}</h3>
      <p>Consumidores directos: {target.direct.map(({ id }) => name(id)).join(", ") || "Ninguno identificado"}</p>
      <p>Consumidores transitivos: {target.transitive.map(({ id }) => name(id)).join(", ") || "Ninguno identificado"}</p>
      <p>Sin relación identificada: {target.unrelated.map(name).join(", ") || "Ninguno"}</p>
      <ul>{[...target.direct, ...target.transitive].map(({ id, distance, path }) =>
        <li key={id}>{name(id)} · distancia {distance} · {[...path].reverse().map(name).join(" → ")}</li>)}</ul>
    </section>)}
    {parsed.data.impactContracts.length > 0 && <section>
      <h3 className="font-semibold">Contratos potencialmente afectados</h3>
      <ul>{parsed.data.impactContracts.map((edge) => <li key={`${edge.consumerId}-${edge.providerId}-${edge.contract.operation}`}>
        {name(edge.consumerId)} → {name(edge.providerId)} · {edge.contract.protocol} {edge.contract.operation} {edge.contract.path}
        <ul className="ml-4">{edge.evidence.map((ref) => <li key={ref.id}>{ref.file ?? ref.id} · {ref.limitation}</li>)}</ul>
      </li>)}</ul>
    </section>}
    {parsed.data.missingReports.length > 0 && <p>Información pendiente: {parsed.data.missingReports.map(name).join(", ")}.</p>}
    {parsed.data.intelligence?.impact && <section>
      <h3 className="font-semibold">Evaluación semántica</h3>
      <ul>{parsed.data.intelligence.impact.assessments.map(({ nodeId, categories, reason }) => {
        const labels = {
          POSSIBLE_MODIFICATION: "Posible modificación", INSPECTION: "Inspección",
          CONTRACT_VALIDATION: "Validación de contrato", TESTS: "Pruebas",
          NO_IDENTIFIED_IMPACT: "Sin impacto identificado", UNKNOWN: "Impacto desconocido",
        };
        return <li key={nodeId}><strong>{name(nodeId)} · {categories.map((category) => labels[category]).join(", ")}</strong>: {reason}</li>;
      })}</ul>
    </section>}
    <ul>{parsed.data.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
    <details><summary>Datos del informe (contratos, evidencia y evaluaciones)</summary>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(result, null, 2)}</pre>
    </details>
  </div>;
}

export function EcosystemDetail({ data }: { data: Detail }) {
  const { ecosystem, role, snapshot, history } = data;
  const endpoint = `/api/ecosystems/${ecosystem.id}`;
  const editable = role === "OWNER" && ecosystem.status === "ACTIVE";
  const nodes = snapshot.nodes.filter(({ archived }) => !archived);
  const label = (id: string) => snapshot.nodes.find((node) => node.id === id)?.name ?? id;
  return <article className="space-y-6">
    <header className="space-y-2">
      <Link href="/dashboard/ecosystems" className="underline">Ecosistemas</Link>
      <h1 className="text-3xl font-semibold">{ecosystem.name}</h1>
      <p>{ecosystem.description}</p><p>{ecosystem.purpose}</p>
      <p>{ecosystem.status} · Grafo v{ecosystem.graphVersion}</p>
      <nav aria-label="Secciones del ecosistema" className="flex flex-wrap gap-3">
        {[["projects", "Proyectos"], ["external", "Sistemas externos"], ["dependencies", "Dependencias"], ["graph", "Grafo"], ["impact", "Impacto"], ["history", "Historial"]]
          .map(([anchor, text]) => <a key={anchor} className="underline" href={`#${anchor}`}>{text}</a>)}
      </nav>
    </header>
    {editable && <details><summary>Editar o archivar ecosistema</summary>
      <EcosystemForm endpoint={endpoint} submit="Guardar ecosistema" payload={(form) => ({ action: "edit", data: Object.fromEntries(form) })}>
        <EcosystemFields initial={ecosystem} />
      </EcosystemForm>
      <EcosystemForm endpoint={endpoint} submit="Archivar ecosistema" compact payload={() => ({ action: "archive" })} />
    </details>}
    <section id="projects" className="space-y-3">
      <h2 className="text-xl font-semibold">Proyectos asociados</h2>
      {!snapshot.nodes.some(({ kind }) => kind === "PROJECT") && <p>No hay proyectos asociados.</p>}
      <ul className="space-y-2">{snapshot.nodes.filter(({ kind }) => kind === "PROJECT").map((node) => <li key={node.id}>
        <Link href={`/dashboard/projects/${node.projectId}`} className="underline">{node.name}</Link> {node.archived && "· Archivado"}{" "}
        {editable && <EcosystemForm endpoint={endpoint} submit={`Retirar ${node.name}`} compact payload={() => ({ action: "removeProject", nodeId: node.id })} />}
      </li>)}</ul>
      {editable && data.projects.length > 0 && <EcosystemForm endpoint={endpoint} submit="Asociar proyecto"
        payload={(form) => ({ action: "associate", projectId: form.get("projectId") })}>
        <label>Proyecto disponible <select className={selectStyle} name="projectId">
          {data.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
      </EcosystemForm>}
    </section>
    <section id="external" className="space-y-3">
      <h2 className="text-xl font-semibold">Sistemas externos</h2>
      {data.systems.length === 0 && <p>No hay sistemas externos.</p>}
      {data.systems.map(({ id, external }) => external && <article key={id} className="rounded border p-3">
        <h3>{external.name} · {external.category} {external.archivedAt && "· Archivado"}</h3>
        <p>{external.description} {external.sanitizedEndpoint}</p>
        {editable && !external.archivedAt && <details><summary>Editar o archivar {external.name}</summary>
          <EcosystemForm endpoint={endpoint} submit="Guardar sistema" payload={(form) => ({ action: "editExternal", nodeId: id, data: Object.fromEntries(form) })}>
            <SystemFields system={external} />
          </EcosystemForm>
          <EcosystemForm endpoint={endpoint} submit="Archivar sistema" compact payload={() => ({ action: "archiveExternal", nodeId: id })} />
        </details>}
      </article>)}
      {editable && <EcosystemForm endpoint={endpoint} submit="Registrar sistema externo"
        payload={(form) => ({ action: "registerExternal", data: Object.fromEntries(form) })}><SystemFields /></EcosystemForm>}
    </section>
    <section id="dependencies" className="space-y-3">
      <h2 className="text-xl font-semibold">Dependencias</h2><p>A → B significa que A consume o depende de B.</p>
      {snapshot.edges.length === 0 && <p>No hay dependencias registradas.</p>}
      {snapshot.edges.map((edge) => <article key={edge.id} className="space-y-2 rounded border p-3">
        <h3>{label(edge.consumerId)} → {label(edge.providerId)} · {edge.type} · {relationStatus(edge)}</h3>
        <p>{edge.description} {edge.scope}</p>
        {edge.contract && <p>Contrato {edge.source === "DECLARED" ? "declarado" : "estático"}: {edge.contract.protocol} {edge.contract.operation} {edge.contract.path} · {edge.contract.request} → {edge.contract.response} {edge.contract.version}</p>}
        <details><summary>Evidencias de la relación</summary>
          {edge.evidence.length === 0 && <p>Sin evidencia vinculada.</p>}
          <ul>{edge.evidence.map((ref) => <li key={ref.id}><Link className="underline" href={`/dashboard/projects/${ref.projectId}/analyses/${ref.reportId}`}>{ref.file ?? ref.id}</Link> · {ref.kind} · {ref.observation} · {ref.limitation}</li>)}</ul>
        </details>
        {editable && !edge.outdated && <div className="flex gap-2">
          {(["CONFIRMED", "REJECTED"] as const).filter((review) => review !== edge.review).map((review) =>
            <EcosystemForm endpoint={endpoint} key={review} submit={review === "CONFIRMED" ? "Confirmar relación" : "Rechazar relación"} compact
              payload={() => ({ action: "review", relationId: edge.id, review })} />)}
        </div>}
        {editable && edge.source === "DECLARED" && <details><summary>Editar relación declarada</summary>
          <EcosystemForm endpoint={endpoint} submit="Guardar relación" payload={(form) => ({ action: "editRelation", relationId: edge.id, data: relationData(form) })}>
            <RelationFields relation={edge} />
          </EcosystemForm>
        </details>}
      </article>)}
      {editable && nodes.length > 0 && <EcosystemForm endpoint={endpoint} submit="Declarar relación"
        payload={(form) => ({ action: "declare", consumerId: form.get("consumerId"), providerId: form.get("providerId"), data: relationData(form) })}>
        {[["consumerId", "Consumidor (origen)"], ["providerId", "Proveedor (destino)"]].map(([key, title]) =>
          <label className="block" key={key}>{title}<select className={selectStyle} name={key}>
            {nodes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select></label>)}
        <RelationFields />
      </EcosystemForm>}
    </section>
    <section id="graph" className="space-y-3"><h2 className="text-xl font-semibold">Grafo del ecosistema</h2><EcosystemGraph snapshot={snapshot} /></section>
    <section id="analyses" className="space-y-3"><h2 className="text-xl font-semibold">Análisis del ecosistema</h2>
      {editable && <AnalyzeForm endpoint={endpoint} id={ecosystem.id} nodes={nodes} kind="GRAPH" />}
    </section>
    <section id="impact" className="space-y-3"><h2 className="text-xl font-semibold">Análisis de impacto</h2>
      {editable && nodes.length > 0 && <AnalyzeForm endpoint={endpoint} id={ecosystem.id} nodes={nodes} kind="IMPACT" />}
      {snapshot.nodes.length === 0 && <p>Agregue un nodo para analizar impacto.</p>}
    </section>
    <section id="history" className="space-y-3"><h2 className="text-xl font-semibold">Historial</h2>
      {history.length === 0 && <p>No hay análisis del ecosistema.</p>}
      <ul>{history.map((item) => <li key={item.id}><Link className="underline" href={`/dashboard/ecosystems/${ecosystem.id}/analyses/${item.id}`}>
        {item.kind} · {item.mode} · {item.status} · grafo v{item.graphVersion}</Link> {item.outdated && "· Potencialmente obsoleto"}</li>)}</ul>
      <details><summary>Revisiones de relaciones</summary>
        <ul>{data.revisions.map((item) => <li key={`${item.dependencyId}-${item.graphVersion}`}>v{item.graphVersion} · {item.action} · {item.actorId}</li>)}</ul>
      </details>
    </section>
  </article>;
}
