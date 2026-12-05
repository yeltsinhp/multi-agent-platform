import { Edit, FolderPlus } from "lucide-react";
import Link from "next/link";
import { ArchiveButton } from "@/components/archive-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequiredSession } from "@/lib/session";
import { getMembership } from "@/lib/server/memberships";
import { getWorkspace } from "@/lib/server/workspaces";

export default async function WorkspaceDetailPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const [session, { workspaceId }] = await Promise.all([getRequiredSession(), params]);
  const [workspace, membership] = await Promise.all([
    getWorkspace(session.user.id, workspaceId),
    getMembership(session.user.id, workspaceId),
  ]);
  const owner = membership?.role === "OWNER";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-muted-foreground">Workspaces / Detalle</p><h1 className="mt-2 text-3xl font-semibold">{workspace.name}</h1><p className="mt-2 text-muted-foreground">{workspace.description ?? "Sin descripción"}</p></div><div className="flex gap-2">{owner && <><Link className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm" href={`/dashboard/workspaces/${workspace.id}/edit`}><Edit className="size-4" /> Editar</Link><Link className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm text-primary-foreground" href={`/dashboard/projects/new?workspaceId=${workspace.id}`}><FolderPlus className="size-4" /> Proyecto</Link></>}</div></div>
      <div className="grid gap-4 sm:grid-cols-3"><Card><CardHeader><CardTitle className="text-sm">Categoría</CardTitle></CardHeader><CardContent>{workspace.category ?? "No declarada"}</CardContent></Card><Card><CardHeader><CardTitle className="text-sm">Tu rol</CardTitle></CardHeader><CardContent><Badge>{membership?.role}</Badge></CardContent></Card><Card><CardHeader><CardTitle className="text-sm">Recursos</CardTitle></CardHeader><CardContent>{workspace._count.projects} proyectos · {workspace._count.memberships} miembros</CardContent></Card></div>
      {owner && <Card className="border-destructive/30"><CardHeader><CardTitle>Zona de archivado</CardTitle></CardHeader><CardContent><ArchiveButton endpoint={`/api/workspaces/${workspace.id}/archive`} redirectTo="/dashboard/workspaces" label={`el Workspace “${workspace.name}”`} /></CardContent></Card>}
    </div>
  );
}
