import { notFound } from "next/navigation";
import { SpecialistManager } from "@/components/specialist-manager";
import { getRequiredSession } from "@/lib/session";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { specialistView } from "@/lib/server/specialists";
import { ServiceError } from "@/lib/server/errors";

export default async function LibraryPage({ params, searchParams }: {
  params: Promise<{ library: string; item?: string[] }>;
  searchParams: Promise<{ projectId?: string; analysisId?: string; workspaceId?: string }>;
}) {
  const { library, item } = await params;
  if ((library !== "agents" && library !== "skills") || (item && item.length !== 1)) notFound();
  const { user } = await getRequiredSession();
  const { projectId, analysisId, workspaceId } = await searchParams;
  const active = workspaceId ?? (await getActiveWorkspace(user.id))?.id;
  if (!active) return <p>Selecciona un Workspace activo.</p>;
  const data = await specialistView(user.id, active, { ...(projectId ? { projectId } : {}), ...(analysisId ? { analysisId } : {}) }).catch((error) => {
    if (error instanceof ServiceError && error.status < 500) notFound();
    throw error;
  });
  const definitionId = item?.[0];
  if (definitionId && !data.definitions.some((d) => d.id === definitionId && (d.kind === "SKILL") === (library === "skills"))) notFound();
  return <section className="space-y-4">
    <h1 className="text-3xl font-semibold">{library === "agents" ? "Agentes" : "Skills"}</h1>
    <SpecialistManager data={data} workspaceId={active} section={library} {...(projectId ? { projectId } : {})}
      {...(definitionId ? { definitionId } : {})} />
  </section>;
}
