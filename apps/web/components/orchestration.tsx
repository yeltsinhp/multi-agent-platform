"use client";

import { useState } from "react";
import { Background, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { EcosystemForm, TextInput } from "./ecosystem-form";
import type { listOrchestration } from "@/lib/server/orchestration";
import type { PlanDocument } from "@/lib/server/orchestration-plan";
import { z } from "zod";

const synthesisView = z.object({
  outcome: z.string(), provisional: z.boolean(), limitations: z.array(z.string()), recommendation: z.string(),
  reconciliation: z.array(z.object({ unitId: z.string().nullable(), reason: z.string() })),
  units: z.array(z.object({ unitId: z.string(), status: z.string(), reason: z.string().nullable(),
    causes: z.array(z.object({ unitId: z.string(), reason: z.string() })) })),
  criteria: z.array(z.object({ id: z.string(), description: z.string(), required: z.boolean(), status: z.string(),
    evaluations: z.array(z.object({ unitId: z.string(), reviewId: z.string().nullable(), reason: z.string().nullable(),
      limitation: z.string().nullable(), missing: z.string().nullable(),
      evidence: z.array(z.object({ id: z.string() })) })) })),
});

export function OrchestrationPanel({ plans, owner, workspaceId, taskId, fixtureEnabled }: {
  plans: Awaited<ReturnType<typeof listOrchestration>>; owner: boolean; workspaceId: string; taskId: string; fixtureEnabled: boolean;
}) {
  const [selected, select] = useState("");
  const endpoint = `/api/orchestration?workspaceId=${encodeURIComponent(workspaceId)}`;
  const plan = plans.find(({ id }) => id === selected) ?? plans[0];
  const document = plan?.document as PlanDocument | undefined;
  const [unitId, selectUnit] = useState("");
  const unit = document?.units.find(({ id }) => id === unitId);
  const synthesis = synthesisView.safeParse(plan?.synthesis).data;
  return <section className="space-y-3" aria-label="Orquestación">
    <h2 className="text-xl font-semibold">Planificación y ejecución</h2>
    {owner && <EcosystemForm endpoint={endpoint} submit="Proponer plan" payload={(form) => ({
      action: "propose", taskId, request: { description: form.get("description"), strategy: form.get("strategy"),
        budget: Number(form.get("budget")), priority: Number(form.get("priority")),
        targetProjectId: form.get("targetProjectId") || undefined,
        criterionRequirements: JSON.parse(String(form.get("criterionRequirements") || "[]")) },
    })}>
      <TextInput label="Descripción de la solicitud" name="description" required />
      <TextInput label="ID del proyecto objetivo (opcional)" name="targetProjectId" />
      <details><summary>Configurar requisitos de evidencia</summary>
        <label className="block">Criterios (JSON)<textarea name="criterionRequirements" rows={3} placeholder="[]"
          className="block w-full border" /></label>
        <p>Cada criterio admite description, required y evidenceType: STATIC, PROPOSAL, SIMULATED, AUTOMATED_TEST, RUNTIME o HUMAN_CONFIRMATION.</p>
      </details>
      <label>Estrategia <select name="strategy" defaultValue="HYBRID">{["SEQUENTIAL", "PARALLEL", "HIERARCHICAL", "NETWORK", "HYBRID"].map((v) =>
        <option key={v}>{v}</option>)}</select></label>
      <label>Presupuesto <input name="budget" type="number" min="2" max="12" defaultValue="6" required /></label>
      <label>Prioridad <input name="priority" type="number" min="0" max="9" defaultValue="0" required /></label>
    </EcosystemForm>}
    {!!plans.length && <label>Versión del plan <select value={plan?.id ?? ""} onChange={(e) => select(e.target.value)}>
      {plans.map((item) => <option key={item.id} value={item.id}>v{item.version} · {item.status}</option>)}
    </select></label>}
    {plan && document && <>
      <p>{document.request.strategy} · {plan.status} · {plan.executionState ?? "Sin iniciar"} · {plan.reserved}/{document.request.budget} reservas</p>
      <p className="break-all">Digest: {plan.digest}</p>
      {plan.executions.some(({ machine }) => machine.providerPauseCode) && <p>
        Motor pausado: {plan.executions.find(({ machine }) => machine.providerPauseCode)?.machine.providerPauseCode}.
      </p>}
      <p>Clasificación: {document.classification.join(", ")}</p>
      <ul>{document.uncertainties.map((item) => <li key={item}>{item}</li>)}</ul>
      <div className="h-72 rounded border" aria-label="Grafo de dependencias del plan">
        <ReactFlow fitView nodesDraggable={false} nodesConnectable={false}
          onNodeClick={(_, node) => selectUnit(node.id)}
          nodes={document.units.map((item, index) => ({ id: item.id, position: { x: (index % 3) * 235, y: Math.floor(index / 3) * 100 },
            data: { label: `${item.id} · ${plan.units.find((unit) => unit.id === item.id)?.reason
              ?? plan.executions.find((job) => job.orchestrationUnitId === item.id)?.status ?? "PROPUESTA"}` } }))}
          edges={document.units.flatMap((item) => item.dependencies.map((source) => ({ id: `${source}:${item.id}`, source, target: item.id })))}>
          <Background />
        </ReactFlow>
      </div>
      {unit && <p>{unit.objective} · Proyecto {unit.projectId} · Especialista {unit.participantId} · Verificador {unit.reviewerId ?? "—"}</p>}
      <details><summary>Alcance, unidades y evidencia</summary><pre className="overflow-auto">{JSON.stringify(document, null, 2)}</pre></details>
      {owner && plan.id === plans[0]?.id && <details><summary>Editar unidades en una nueva versión</summary>
        <EcosystemForm endpoint={endpoint} submit="Crear nueva versión" payload={(form) => ({
          action: "revise", taskId, planId: plan.id, digest: plan.digest, units: JSON.parse(String(form.get("units"))),
        })}>
          <label className="block">Unidades (JSON)<textarea key={plan.id} className="block w-full border" name="units"
            defaultValue={JSON.stringify(document.units, null, 2)} rows={8} required /></label>
        </EcosystemForm>
      </details>}
      <details><summary>Estado, turnos y resultados aceptados</summary><pre className="overflow-auto">{JSON.stringify({
        executions: plan.executions, accepted: plan.accepted,
      }, null, 2)}</pre></details>
      {synthesis && <section aria-label="Síntesis técnica">
        <h3>{synthesis.provisional ? "Síntesis provisional" : "Síntesis final"} · {synthesis.outcome}</h3>
        <p>{synthesis.recommendation}</p>
        <ul>{synthesis.units.filter(({ reason }) => reason).map(({ unitId, reason, causes }) =>
          <li key={unitId}>{unitId}: {reason}. {causes.map((cause) => `${cause.unitId}: ${cause.reason}`).join("; ")}</li>)}</ul>
        {synthesis.reconciliation.map(({ unitId, reason }) => <p key={unitId}>Reconciliación pendiente: {unitId} · {reason}</p>)}
        {synthesis.limitations.map((text) => <p key={text}>{text}</p>)}
      </section>}
      {!!document.acceptance?.length && <section aria-label="Criterios de aceptación">
        <h3>Criterios de aceptación</h3>
        {document.acceptance.map((criterion) => {
          const evaluated = synthesis?.criteria.find(({ id }) => id === criterion.id);
          return <details key={criterion.id}>
            <summary>{criterion.description} · {criterion.required ? "Obligatorio" : "Opcional"} · {evaluated?.status ?? "PENDING"}</summary>
            <p>Evidencia requerida: {criterion.evidenceType}</p>
            <p>Unidades: {document.units.filter(({ criteria }) => criteria.includes(criterion.description)).map(({ id }) => id).join(", ")}</p>
            {evaluated?.evaluations.map((row) => <div key={row.unitId}>
              <p>{row.unitId} · Revisión: {row.reviewId ?? "Pendiente"} · Evidencia: {row.evidence.map(({ id }) => id).join(", ") || "Pendiente"}</p>
              <p>{row.reason} {row.limitation} {row.missing}</p>
            </div>)}
          </details>;
        })}
      </section>}
      {plan.synthesis && <details><summary>Datos de la síntesis</summary><pre className="overflow-auto">{JSON.stringify(plan.synthesis, null, 2)}</pre></details>}
      {owner && plan.id === plans[0]?.id && !plan.startedAt && (document.inferredScope as {
        candidates?: { projectId: string | null; classification: string; authorized: boolean }[];
      } | undefined)?.candidates?.filter((candidate) => candidate.projectId && !candidate.authorized && candidate.classification === "CONTRACT_REVIEW")
        .map((candidate) => <EcosystemForm key={candidate.projectId} endpoint={endpoint} compact submit={`Autorizar proyecto ${candidate.projectId}`}
          payload={() => ({ action: "authorizeScope", taskId, planId: plan.id, digest: plan.digest, projectId: candidate.projectId })} />)}
      {owner && plan.id === plans[0]?.id && plan.status === "READY_FOR_APPROVAL" && ["approve", "reject"].map((action) =>
        <EcosystemForm key={action} endpoint={endpoint} compact submit={action === "approve" ? "Aprobar versión" : "Rechazar versión"}
          payload={() => ({ action, taskId, planId: plan.id, digest: plan.digest })} />)}
      {owner && fixtureEnabled && plan.id === plans[0]?.id && plan.status === "APPROVED" && !plan.startedAt &&
        <EcosystemForm endpoint={endpoint} submit="Iniciar en fixtures" payload={(form) => ({
          action: "start", taskId, planId: plan.id, digest: plan.digest, machineId: form.get("machine"), consent: form.get("consent") === "on",
        })}>
          <TextInput label="ID de máquina local" name="machine" required />
          <label><input type="checkbox" name="consent" required /> Autorizo IA para esta ejecución sobre datos sintéticos</label>
        </EcosystemForm>}
      {owner && plan.startedAt && !plan.cancelledAt && plan.executionState !== "COMPLETED" &&
        <EcosystemForm endpoint={endpoint} compact submit="Cancelar plan en ejecución"
          payload={() => ({ action: "cancel", taskId, planId: plan.id, digest: plan.digest })} />}
      {owner && ["RUNNING", "PENDING", "PAUSED"].includes(plan.executionState ?? "") && <EcosystemForm endpoint={endpoint} compact
        submit={plan.pausedAt ? "Reanudar ejecución" : "Pausar entre unidades"} payload={() => ({
          action: plan.pausedAt ? "resume" : "pause", taskId, planId: plan.id, digest: plan.digest,
        })} />}
    </>}
  </section>;
}
