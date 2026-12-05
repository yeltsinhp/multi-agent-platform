import { WorkspaceForm } from "@/components/workspace-form";
import { getRequiredSession } from "@/lib/session";
import { requireWorkspaceOwner } from "@/lib/server/memberships";
import { getWorkspace } from "@/lib/server/workspaces";

export default async function EditWorkspacePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const [session, { workspaceId }] = await Promise.all([getRequiredSession(), params]);
  await requireWorkspaceOwner(session.user.id, workspaceId);
  const workspace = await getWorkspace(session.user.id, workspaceId);
  return <div className="space-y-6"><div><p className="text-sm text-muted-foreground">Workspaces / {workspace.name} / Editar</p><h1 className="mt-2 text-3xl font-semibold">Editar Workspace</h1></div><WorkspaceForm workspaceId={workspace.id} defaults={{ name: workspace.name, description: workspace.description ?? "", category: workspace.category ?? "" }} /></div>;
}
