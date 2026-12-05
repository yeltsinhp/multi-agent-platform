import { Plus, Search, UsersRound } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getRequiredSession } from "@/lib/session";
import { listWorkspaces } from "@/lib/server/workspaces";

export const metadata = { title: "Workspaces" };

export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string }>;
}) {
  const [session, query] = await Promise.all([getRequiredSession(), searchParams]);
  const status = query.status === "ARCHIVED" ? "ARCHIVED" as const : "ACTIVE" as const;
  const memberships = await listWorkspaces(session.user.id, {
    ...(query.search === undefined ? {} : { search: query.search }),
    status,
  });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-3xl font-semibold">Workspaces</h1><p className="mt-2 text-muted-foreground">Espacios independientes para cualquier agrupación de proyectos.</p></div>
        <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" href="/dashboard/workspaces/new"><Plus className="size-4" /> Crear</Link>
      </div>
      <form className="flex flex-wrap gap-2">
        <div className="relative min-w-64 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input name="search" defaultValue={query.search} className="pl-9" placeholder="Buscar Workspace" /></div>
        <select name="status" defaultValue={status} className="h-10 rounded-md border bg-background px-3 text-sm"><option value="ACTIVE">Activos</option><option value="ARCHIVED">Archivados</option></select>
        <button className="rounded-md border px-4 text-sm">Filtrar</button>
      </form>
      {memberships.length === 0 ? (
        <Card className="border-dashed"><CardContent className="flex flex-col items-center py-12 text-center"><UsersRound className="mb-4 size-8 text-muted-foreground" /><p>No hay Workspaces para este filtro.</p></CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {memberships.map(({ workspace, role }) => (
            <Link key={workspace.id} href={`/dashboard/workspaces/${workspace.id}`} className="rounded-xl border bg-card p-6 transition hover:border-primary/50">
              <div className="flex items-start justify-between gap-3"><h2 className="font-semibold">{workspace.name}</h2><Badge>{role}</Badge></div>
              <p className="mt-2 min-h-10 text-sm text-muted-foreground">{workspace.description ?? "Sin descripción"}</p>
              <div className="mt-4 flex gap-2 text-xs text-muted-foreground"><span>{workspace.category ?? "Sin categoría"}</span><span>·</span><span>{workspace._count.projects} proyectos activos</span><span>·</span><span>{workspace.status}</span></div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
