import { Edit, ScanSearch } from "lucide-react";
import Link from "next/link";
import { ArchiveButton } from "@/components/archive-button";
import { AnalyzerPanel } from "@/components/analyzer-panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequiredSession } from "@/lib/session";
import { getProject } from "@/lib/server/projects";
import { getProjectAccess, listProjectAnalyses } from "@/lib/server/project-analysis";
import { getActiveWorkspace } from "@/lib/server/workspace-context";

export default async function ProjectDetailPage({ params }: { params: Promise<{ projectId: string }> }) {
  const [session, { projectId }] = await Promise.all([getRequiredSession(), params]);
  const active = await getActiveWorkspace(session.user.id);
  if (active === null) return <p>Selecciona un Workspace activo.</p>;
  const [project, access, analyses] = await Promise.all([
    getProject(session.user.id, active.id, projectId),
    getProjectAccess(session.user.id, active.id, projectId),
    listProjectAnalyses(session.user.id, active.id, projectId),
  ]);
  const owner = active.role === "OWNER";
  return (
    <div className="space-y-6">
      <Link className="underline" href={`/dashboard/agents?workspaceId=${project.workspaceId}&projectId=${project.id}`}>Agentes y equipo del proyecto</Link>
      <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-muted-foreground">Proyectos / {project.workspace.name}</p><h1 className="mt-2 text-3xl font-semibold">{project.name}</h1><p className="mt-2 text-muted-foreground">{project.description ?? "Sin descripción"}</p></div>{owner && project.status === "ACTIVE" && <Link className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm" href={`/dashboard/projects/${project.id}/edit`}><Edit className="size-4" /> Editar</Link>}</div>
      <div className="grid gap-4 md:grid-cols-2"><Card><CardHeader><CardTitle>Información declarada</CardTitle></CardHeader><CardContent className="space-y-3 text-sm"><p><span className="text-muted-foreground">Objetivo:</span> {project.projectPurpose ?? "No declarado"}</p><p><span className="text-muted-foreground">Etapa:</span> {project.lifecycleStage}</p><p><span className="text-muted-foreground">Arquitectura:</span> {project.declaredArchitecture ?? "Detectar automáticamente durante el análisis"}</p><div className="flex flex-wrap gap-2">{project.architectureTags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div></CardContent></Card><Card><CardHeader><CardTitle>Ubicación registrada</CardTitle></CardHeader><CardContent className="space-y-3 text-sm"><p className="break-all font-mono">{project.localPath}</p><Badge>{project.pathVerificationStatus}</Badge><p className="text-muted-foreground">Registrada, pero no verificada ni autorizada para análisis. No se accedió al sistema de archivos.</p></CardContent></Card></div>
      <Card><CardHeader><CardTitle><span className="flex items-center gap-2"><ScanSearch className="size-5" /> Project Analyzer</span></CardTitle></CardHeader><CardContent>{project.status === "ARCHIVED" ? <p>El proyecto está archivado.</p> : <AnalyzerPanel workspaceId={active.id} projectId={project.id} owner={owner} access={access === null ? null : { status: access.status, machineName: access.machine.name, platform: access.machine.platform, grantStatus: access.grants[0]?.status ?? null, allowAiProcessing: access.grants[0]?.allowAiProcessing ?? false, scopes: access.grants[0]?.scopes ?? [], authorizedAt: access.grants[0]?.authorizedAt?.toLocaleString("es") ?? null }} />}</CardContent></Card>
      <Card><CardHeader><CardTitle>Historial de análisis</CardTitle></CardHeader><CardContent className="space-y-3">{analyses.length === 0 ? <p className="text-sm text-muted-foreground">Todavía no existen análisis.</p> : analyses.map((analysis) => <Link className="flex items-center justify-between rounded-md border p-3 hover:bg-muted" href={`/dashboard/projects/${project.id}/analyses/${analysis.id}`} key={analysis.id}><span>Análisis v{analysis.version} · {analysis.mode}</span><Badge>{analysis.status}</Badge></Link>)}</CardContent></Card>
      <p className="text-xs text-muted-foreground">Registrado: {project.createdAt.toLocaleString("es")} · Actualizado: {project.updatedAt.toLocaleString("es")}</p>
      {owner && project.status === "ACTIVE" && <Card className="border-destructive/30"><CardHeader><CardTitle>Zona de archivado</CardTitle></CardHeader><CardContent><ArchiveButton endpoint={`/api/projects/${project.id}/archive?workspaceId=${active.id}`} redirectTo="/dashboard/projects" label={`el proyecto “${project.name}”`} /></CardContent></Card>}
    </div>
  );
}
