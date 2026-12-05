import { FolderKanban, Plus, Search } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getRequiredSession } from "@/lib/session";
import { listProjects } from "@/lib/server/projects";
import { getActiveWorkspace } from "@/lib/server/workspace-context";

export const metadata = { title: "Proyectos" };

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string }>;
}) {
  const [session, query] = await Promise.all([getRequiredSession(), searchParams]);
  const activeWorkspace = await getActiveWorkspace(session.user.id);
  const status = query.status === "ARCHIVED" ? "ARCHIVED" as const : "ACTIVE" as const;
  const projects = activeWorkspace === null
    ? []
    : await listProjects(session.user.id, activeWorkspace.id, {
        ...(query.search === undefined ? {} : { search: query.search }),
        status,
      });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-3xl font-semibold">Proyectos</h1><p className="mt-2 text-muted-foreground">{activeWorkspace === null ? "Selecciona un Workspace activo." : `Proyectos de ${activeWorkspace.name}`}</p></div>
        {activeWorkspace?.role === "OWNER" && <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" href="/dashboard/projects/new"><Plus className="size-4" /> Registrar</Link>}
      </div>
      <form className="flex flex-wrap gap-2"><div className="relative min-w-64 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input name="search" defaultValue={query.search} className="pl-9" placeholder="Buscar nombre o arquitectura" /></div><select name="status" defaultValue={status} className="h-10 rounded-md border bg-background px-3 text-sm"><option value="ACTIVE">Activos</option><option value="ARCHIVED">Archivados</option></select><button className="rounded-md border px-4 text-sm">Filtrar</button></form>
      {projects.length === 0 ? (
        <Card className="border-dashed"><CardContent className="flex flex-col items-center py-12 text-center"><FolderKanban className="mb-4 size-8 text-muted-foreground" /><p>{activeWorkspace === null ? "No hay contexto activo." : "No hay proyectos para este filtro."}</p></CardContent></Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm"><thead className="bg-muted/50 text-muted-foreground"><tr><th className="p-4">Proyecto</th><th className="p-4">Clasificación</th><th className="p-4">Etapa</th><th className="p-4">Ubicación</th><th className="p-4">Análisis</th><th className="p-4">Estado</th></tr></thead><tbody>
            {projects.map((project) => <tr key={project.id} className="border-t"><td className="p-4"><Link className="font-medium hover:underline" href={`/dashboard/projects/${project.id}`}>{project.name}</Link><p className="mt-1 max-w-xs text-xs text-muted-foreground">{project.description ?? project.workspace.name}</p></td><td className="p-4">{project.classificationMode === "AUTO_DETECT" ? "Detectar automáticamente" : project.declaredArchitecture ?? project.architectureTags.join(", ")}</td><td className="p-4">{project.lifecycleStage}</td><td className="p-4"><Badge>{project.pathVerificationStatus}</Badge></td><td className="p-4">{project.analysisStatus}</td><td className="p-4">{project.status}</td></tr>)}
          </tbody></table>
        </div>
      )}
    </div>
  );
}
