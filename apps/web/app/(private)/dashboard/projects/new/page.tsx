import { ProjectForm } from "@/components/project-form";
import { getRequiredSession } from "@/lib/session";
import { listWorkspaces } from "@/lib/server/workspaces";
import { getActiveWorkspace } from "@/lib/server/workspace-context";

export const metadata = { title: "Registrar proyecto" };

export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ workspaceId?: string }>;
}) {
  const [session, query] = await Promise.all([getRequiredSession(), searchParams]);
  const [memberships, active] = await Promise.all([
    listWorkspaces(session.user.id),
    getActiveWorkspace(session.user.id),
  ]);
  const ownerWorkspaces = memberships
    .filter(({ role }) => role === "OWNER")
    .map(({ workspace }) => ({ id: workspace.id, name: workspace.name }));
  const requested = ownerWorkspaces.find(({ id }) => id === query.workspaceId)?.id;
  const workspaceId = requested
    ?? ownerWorkspaces.find(({ id }) => id === active?.id)?.id
    ?? ownerWorkspaces[0]?.id;
  if (workspaceId === undefined) {
    return <div className="rounded-xl border border-dashed p-12 text-center"><h1 className="text-2xl font-semibold">No tienes un Workspace editable</h1><p className="mt-2 text-muted-foreground">Solo un OWNER puede registrar proyectos.</p></div>;
  }
  return <div className="space-y-6"><div><p className="text-sm text-muted-foreground">Proyectos / Nuevo</p><h1 className="mt-2 text-3xl font-semibold">Registrar proyecto universal</h1><p className="mt-2 text-muted-foreground">No se inspeccionará la ruta ni se exigirá Git, lenguaje, framework o arquitectura.</p></div><ProjectForm workspaceId={workspaceId} workspaces={ownerWorkspaces} /></div>;
}
