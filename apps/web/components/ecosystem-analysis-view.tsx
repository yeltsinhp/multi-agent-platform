"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { graphSnapshot } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import type { getEcosystemAnalysis } from "@/lib/server/ecosystems";
import { EcosystemForm } from "./ecosystem-form";
import { EcosystemResult } from "./ecosystem-detail";

export function EcosystemAnalysisView({ analysis, editable }: { analysis: Awaited<ReturnType<typeof getEcosystemAnalysis>>; editable: boolean }) {
  const router = useRouter();
  const working = analysis.status === "RUNNING" || analysis.status === "PENDING";
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => router.refresh(), 1_500);
    return () => clearInterval(timer);
  }, [working, router]);
  const snapshot = graphSnapshot.parse(analysis.snapshot);
  return <div className="space-y-3">
    <p role="status" aria-label="Estado del análisis">{analysis.status}</p>
    <p>Grafo de entrada v{analysis.graphVersion} · {analysis.mode} · {analysis.modelRequestCount} solicitudes reservadas</p>
    {analysis.errorCode && <p>{analysis.errorCode}</p>}
    {editable && (working || analysis.status === "BLOCKED") &&
      <EcosystemForm endpoint={`/api/ecosystems/${analysis.ecosystemId}`} submit={working ? "Cancelar análisis" : "Reanudar análisis"}
        compact payload={() => ({ action: working ? "cancel" : "resume", analysisId: analysis.id })} />}
    <h2 className="font-semibold">Informes individuales utilizados</h2>
    <ul>{snapshot.reports.map((report) => <li key={report.analysisId}>{snapshot.nodes.find(({ id }) => id === report.nodeId)?.name} · v{report.version} · {report.analysisId}</li>)}</ul>
    <EcosystemResult result={analysis.result} snapshot={snapshot} />
    <details><summary>Eventos y procedencia del modelo</summary>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(analysis.events, null, 2)}</pre>
    </details>
  </div>;
}
