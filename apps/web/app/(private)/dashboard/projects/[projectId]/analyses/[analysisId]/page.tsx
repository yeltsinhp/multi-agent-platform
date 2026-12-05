import Link from "next/link";
import { AnalysisLive } from "@/components/analysis-live";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequiredSession } from "@/lib/session";
import { getProjectAnalysis } from "@/lib/server/project-analysis";
import { getActiveWorkspace } from "@/lib/server/workspace-context";

export default async function AnalysisPage({
  params,
}: {
  params: Promise<{ projectId: string; analysisId: string }>;
}) {
  const [session, { projectId, analysisId }] = await Promise.all([
    getRequiredSession(),
    params,
  ]);
  const active = await getActiveWorkspace(session.user.id);
  if (active === null) return <p>Selecciona un Workspace activo.</p>;
  const analysis = await getProjectAnalysis(
    session.user.id,
    active.id,
    projectId,
    analysisId,
  );
  const report = analysis.report as {
    summary?: string;
    detectedClassification?: { architecture?: string | null; tags?: string[] };
    technologies?: Array<{ name: string; category: string; confidence: string; evidenceFile: string }>;
    structure?: { extensionCounts?: Record<string, number> };
    blackboard?: {
      verifier?: { verdict?: string; contradictions?: string[] };
      architect?: { rationale?: string };
      analyst?: { findings?: Array<{ title: string; summary: string; category: string; confidence: string; evidenceIds: string[] }> };
    };
  } | null;
  return (
    <div className="space-y-6">
      <div>
        <Link className="text-sm text-muted-foreground" href={`/dashboard/projects/${projectId}`}>
          ← Volver al proyecto
        </Link>
        <h1 className="mt-2 text-3xl font-semibold">Análisis v{analysis.version}</h1>
        {(analysis.status === "COMPLETED" || analysis.status === "PARTIAL") && <Link className="underline"
          href={`/dashboard/agents?workspaceId=${active.id}&projectId=${projectId}&analysisId=${analysisId}`}>Revisar y materializar recomendaciones</Link>}
        <p className="mt-2 text-muted-foreground">{analysis.mode} · etapa {analysis.stage}</p>
      </div>
      <AnalysisLive
        workspaceId={active.id}
        projectId={projectId}
        analysisId={analysisId}
        initialStatus={analysis.status}
        owner={active.role === "OWNER"}
        mode={analysis.mode}
        errorCode={analysis.errorCode}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle>Verificación</CardTitle></CardHeader><CardContent><Badge>{analysis.verificationStatus}</Badge></CardContent></Card>
        <Card><CardHeader><CardTitle>Solicitudes de modelo</CardTitle></CardHeader><CardContent>{analysis.modelRequestCount}</CardContent></Card>
        <Card><CardHeader><CardTitle>Huella</CardTitle></CardHeader><CardContent className="truncate font-mono text-xs">{analysis.inventoryFingerprint ?? "Pendiente"}</CardContent></Card>
      </div>
      <Card>
        <CardHeader><CardTitle>Resumen</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p>{report?.summary ?? "El informe todavía no está disponible."}</p>
          <p><span className="text-muted-foreground">Arquitectura detectada:</span> {report?.detectedClassification?.architecture ?? "UNKNOWN"}</p>
          <div className="flex flex-wrap gap-2">{report?.detectedClassification?.tags?.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Tecnologías detectadas</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {report?.technologies?.map((item, index) => (
            <div className="rounded border p-3 text-sm" key={`${item.name}-${index}`}>
              <strong>{item.name}</strong> · {item.category} · {item.confidence}
              <p className="text-muted-foreground">Evidencia: {item.evidenceFile}</p>
            </div>
          )) ?? <p>No aplicable o pendiente.</p>}
        </CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Agentes recomendados</CardTitle></CardHeader><CardContent className="space-y-3">{analysis.agentRecommendations.length === 0 ? <p className="text-muted-foreground">Sin propuestas verificadas.</p> : analysis.agentRecommendations.map((agent) => <div className="rounded border p-3" key={agent.id}><strong>{agent.name}</strong><p className="text-sm text-muted-foreground">{agent.kind} · {agent.necessity}</p><p className="mt-1 text-sm">{agent.objective}</p></div>)}</CardContent></Card>
        <Card><CardHeader><CardTitle>Skills recomendadas</CardTitle></CardHeader><CardContent className="space-y-3">{analysis.skillRecommendations.length === 0 ? <p className="text-muted-foreground">Sin propuestas verificadas.</p> : analysis.skillRecommendations.map((skill) => <div className="rounded border p-3" key={skill.id}><strong>{skill.name}</strong><p className="text-sm text-muted-foreground">{skill.category} · {skill.domain}</p><p className="mt-1 text-sm">{skill.objective}</p></div>)}</CardContent></Card>
      </div>
      <Card>
        <CardHeader><CardTitle>Evidencias permitidas</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {analysis.evidences.slice(0, 100).map((evidence) => (
            <div className="flex justify-between gap-4 border-b py-2 text-sm" key={evidence.id} id={evidence.id}>
              <span>{evidence.relativePath ?? evidence.kind}</span>
              <span className="text-muted-foreground">{evidence.summary}</span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">No se expone un explorador de disco ni contenido fuente.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Hallazgos y contraste</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {report?.blackboard?.analyst?.findings?.map((finding, index) => (
            <div className="rounded border p-3" key={`${index}-${finding.title}`}>
              <strong>{finding.title}</strong> · {finding.category} · {finding.confidence}
              <p>{finding.summary}</p>
              <p>Evidencias: {finding.evidenceIds.map((id) => (
                <a className="mr-2 underline" href={`#${analysis.id}-${id}`} key={id}>{id}</a>
              ))}</p>
            </div>
          )) ?? <p>Sin hallazgos de IA.</p>}
          {report?.blackboard?.verifier?.contradictions?.map((item, index) => <p key={index}>{item}</p>)}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Eventos y Blackboard</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <p>Inicio: {analysis.startedAt?.toLocaleString("es") ?? "Pendiente"}</p>
          {analysis.startedAt !== null && analysis.completedAt !== null
            && <p>Duración: {((analysis.completedAt.getTime() - analysis.startedAt.getTime()) / 1_000).toFixed(1)} s</p>}
          <p>Roles: {analysis.sessions.map(({ role }) => role).join(", ") || "Inventario determinista"}</p>
          {analysis.events.map((event) => <p className="text-sm" key={event.id}>{event.sequence}. {event.type} · {event.actor}</p>)}
        </CardContent>
      </Card>
      {analysis.errorMessage !== null && <p className="text-destructive">{analysis.errorCode}: {analysis.errorMessage}</p>}
      {analysis.limitations.length > 0 && <Card><CardHeader><CardTitle>Limitaciones</CardTitle></CardHeader><CardContent><ul className="list-disc space-y-1 pl-5 text-sm">{analysis.limitations.map((item) => <li key={item}>{item}</li>)}</ul></CardContent></Card>}
    </div>
  );
}
