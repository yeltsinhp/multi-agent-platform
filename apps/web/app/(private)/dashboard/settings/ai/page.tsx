import Link from "next/link";
import { getRequiredSession } from "@/lib/session";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { readProviderManager } from "@/lib/server/provider-manager";
import { ConnectionProfiles, RecoverWork } from "@/components/connection-profiles";

export default async function ProviderPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { user } = await getRequiredSession();
  const workspace = await getActiveWorkspace(user.id);
  if (!workspace) return <p>Selecciona un Workspace activo.</p>;
  const requested = Number((await searchParams).days);
  const days = [7, 30, 90].includes(requested) ? requested : 30;
  const data = await readProviderManager(user.id, workspace.id, undefined, days);
  return <section className="space-y-4">
    <h1 className="text-3xl font-semibold">Proveedores y conexiones</h1>
    <p>Motor: OpenCode · identidad y suscripción: desconocidas · cuota, tokens y costes: no disponibles.</p>
    <p>Reservas persistidas: {data.metrics.budgetReserved} · plazas de este Workspace: {data.metrics.slotsInWorkspace} · capacidad global: {data.metrics.globalCapacity}.</p>
    {data.machines.map((machine) => <article key={machine.id} className="rounded border p-3">
      <h2>Disponibilidad del motor</h2>
      <p>{machine.observation?.service ?? "UNKNOWN"} · versión {machine.observation?.version ?? "no observada"} · {machine.stale ? "Diagnóstico desactualizado o ausente" : "Diagnóstico reciente"}</p>
      <p>Autenticación observada: {machine.observation?.authentication ?? "UNKNOWN"} · {machine.checkedAt?.toISOString() ?? "Sin diagnóstico"}</p>
      <p>Modelo solicitado: {machine.observation?.requested ?? "Heredado"} · validación {machine.observation?.selection ?? "NOT_VALIDATED"}</p>
      <p>Predeterminado del motor: {machine.observation?.defaultModel
        ? `${machine.observation.defaultModel.providerID}/${machine.observation.defaultModel.id}` : "No observado"}</p>
      <p>Pausa: {machine.providerPauseCode ?? "Sin pausa registrada"} · comprobar después de: {machine.providerRetryNotBefore?.toISOString() ?? "Sin plazo informado"}</p>
      <details><summary>Catálogo observado</summary>
        <p>Proveedores: {machine.observation?.providers.map(({ id }) => id).join(", ") || "Sin observación"}</p>
        <ul>{machine.observation?.models.map((model) => <li key={`${model.providerID}/${model.id}`}>
          {model.providerID}/{model.id} · {model.enabled && !model.deprecated ? "Disponible en catálogo" : "No disponible"}</li>)}</ul>
      </details>
    </article>)}
    <ConnectionProfiles workspaceId={workspace.id} profiles={data.profiles} owner={data.role === "OWNER"} />
    <section aria-label="Recuperación" className="space-y-2">
      <h2 className="text-xl font-semibold">Recuperación</h2>
      <p>El operador local comprueba el catálogo con <code>npm exec -- tsx scripts/phase-08/provider.ts diagnose</code>.
        Tras resolver la causa en OpenCode y confirmar el drenaje, puede ejecutar <code>npm run analyzer:resume -- --confirm</code>.</p>
      <ul>{data.jobs.map((job) => <li key={job.id}>{job.kind} · {job.id} · {job.status} · {job.errorCode ?? "Sin error registrado"}
        {" · "}reservas {job.modelRequestCount}{job.capacity ? `/${job.capacity}` : ""} · etapa {job.stage ?? "desconocida"}
        {" · "}{job.checkpoint ? "Checkpoint persistido" : "Sin checkpoint observado"}
        {job.model ? ` · modelo resuelto ${job.model.providerID}/${job.model.id}` : ""}
        {job.reconciliationRequired ? " · Reconciliación pendiente" : ""}
        {"projectId" in job && <> · <Link href={`/dashboard/projects/${job.projectId}/analyses/${job.id}`}>Ver análisis</Link></>}
        {"ecosystemId" in job && <> · <Link href={`/dashboard/ecosystems/${job.ecosystemId}/analyses/${job.id}`}>Ver análisis</Link></>}
        {data.role === "OWNER" && job.recovery === "WORKSPACE_OWNER" &&
          !data.machines.find(({ id }) => id === job.machineId)?.providerPauseCode &&
          <RecoverWork workspaceId={workspace.id} executionId={job.id} />}
      </li>)}</ul>
      <details><summary>Historial del motor</summary>
        <ul>{data.events.map((event) => <li key={event.id}>
          {event.createdAt.toISOString()} · {event.kind} · {event.code ?? "Sin código"} · {event.source}
        </li>)}</ul>
      </details>
    </section>
    <section aria-label="Impacto de modelos">
      <h2 className="text-xl font-semibold">Impacto de modelos</h2>
      <p>Un catálogo antiguo, vacío o inaccesible no demuestra que un modelo esté ausente.</p>
      {data.modelImpact.map((row) => <article key={row.machineId}>
        <p>Modelo heredado: {row.catalogState} · {row.checkedAt?.toISOString() ?? "Sin observación"}</p>
        <ul>{row.agents.map((agent) => <li key={agent.assignmentId}>{agent.agent} · {agent.model} · {agent.source} · proyecto {agent.projectId}</li>)}</ul>
        <ul>{row.plans.map((plan, index) => <li key={`${plan.planId}-${plan.unitId}-${index}`}>
          Plan {plan.planId} v{plan.version} · {plan.state} · {plan.unitId} · {plan.model} · {plan.source}
          {plan.executionId ? ` · ejecución ${plan.executionId}` : ""}</li>)}</ul>
        {(row.agents.length > 0 || row.plans.length > 0) && <p>Consulte las alternativas del catálogo. Cualquier cambio material requiere una versión y aprobación nuevas.</p>}
      </article>)}
    </section>
    <section aria-label="Uso por familia">
      <h2 className="text-xl font-semibold">Uso por familia</h2>
      <form><label>Periodo <select name="days" defaultValue={String(days)}>
        {[7, 30, 90].map((value) => <option key={value} value={value}>{value} días</option>)}
      </select></label> <button type="submit">Aplicar periodo</button></form>
      <ul>{data.usage.families.map((row) => <li key={row.family}>{row.family}: {row.jobs} trabajos · {row.reserved} reservas
        {" · "}{row.states.map(({ status, jobs }) => `${status}: ${jobs}`).join(", ")}
        {` · respuestas con modelo observado: ${row.observedResponses} · intentos totales: ${row.actualAttempts ?? "desconocidos"}`}
        {(row.family === "COLLABORATION" || row.family === "ORCHESTRATION") &&
          ` · turnos aceptados: ${row.acceptedNativeTurns} (correcciones: ${row.acceptedNativeCorrections})`}
        {` · recuperaciones registradas: ${row.recoveries}`}</li>)}</ul>
      <details><summary>Turnos por proveedor y modelo</summary>
        <ul>{data.usage.turnGroups.map((row, index) => <li key={index}>
          {row.family} · {row.provider ?? "Desconocido"}/{row.model ?? "Desconocido"} · {row.provenance} · {row.kind} · {row.status} · {row.turns}
        </li>)}</ul>
        <ul>{data.usage.analysisResponses.map((row) => <li key={`${row.family}-${row.provider}-${row.model}`}>
          {row.family} · {row.provider}/{row.model} · {row.responses} respuestas observadas (modelo efectivo)
        </li>)}</ul>
      </details>
      {data.usage.limitations.map((note) => <p key={note}>{note}</p>)}
    </section>
  </section>;
}
