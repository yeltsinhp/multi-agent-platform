import { notFound } from "next/navigation";
import { NewEcosystem } from "@/components/ecosystem-form";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { getRequiredSession } from "@/lib/session";

export default async function NewEcosystemPage() {
  const { user } = await getRequiredSession();
  const workspace = await getActiveWorkspace(user.id);
  if (workspace?.role !== "OWNER") notFound();
  return <section className="space-y-4">
    <h1 className="text-3xl font-semibold">Crear ecosistema</h1>
    <NewEcosystem workspaceId={workspace.id} />
  </section>;
}
