import { ProjectForm } from "@/components/project-form";
import { getRequiredSession } from "@/lib/session";
import { requireWorkspaceOwner } from "@/lib/server/memberships";
import { getProject } from "@/lib/server/projects";
import { getActiveWorkspace } from "@/lib/server/workspace-context";

export default async function EditProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const [session, { projectId }] = await Promise.all([getRequiredSession(), params]);
  const active = await getActiveWorkspace(session.user.id);
  if (active === null) return <p>Selecciona un Workspace activo.</p>;
  await requireWorkspaceOwner(session.user.id, active.id);
  const project = await getProject(session.user.id, active.id, projectId);
  return <div className="space-y-6"><div><p className="text-sm text-muted-foreground">Proyectos / {project.name} / Editar</p><h1 className="mt-2 text-3xl font-semibold">Editar proyecto</h1></div><ProjectForm projectId={project.id} workspaceId={active.id} workspaces={[{ id: active.id, name: active.name }]} defaults={{ name: project.name, description: project.description ?? "", projectPurpose: project.projectPurpose ?? "", localPath: project.localPath, lifecycleStage: project.lifecycleStage, declaredArchitecture: project.declaredArchitecture ?? "", architectureTags: project.architectureTags.join(", ") }} /></div>;
}
