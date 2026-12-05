import { WorkspaceForm } from "@/components/workspace-form";

export const metadata = { title: "Nuevo Workspace" };

export default function NewWorkspacePage() {
  return <div className="space-y-6"><div><p className="text-sm text-muted-foreground">Workspaces / Nuevo</p><h1 className="mt-2 text-3xl font-semibold">Crear Workspace</h1><p className="mt-2 text-muted-foreground">La creación también genera tu membresía OWNER de forma atómica.</p></div><WorkspaceForm /></div>;
}
