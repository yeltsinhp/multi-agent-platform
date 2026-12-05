import { notFound } from "next/navigation";
import { EcosystemDetail } from "@/components/ecosystem-detail";
import { ProjectSpecialistSummaries } from "@/components/project-specialist-summaries";
import { getEcosystem } from "@/lib/server/ecosystems";
import { ServiceError } from "@/lib/server/errors";
import { getRequiredSession } from "@/lib/session";

export default async function EcosystemPage({ params }: { params: Promise<{ ecosystemId: string }> }) {
  const { user } = await getRequiredSession();
  const { ecosystemId } = await params;
  const data = await getEcosystem(user.id, ecosystemId).catch((error: unknown) => {
    if (error instanceof ServiceError && error.status < 500) notFound();
    throw error;
  });
  return <div className="space-y-6"><EcosystemDetail data={data} />
    <ProjectSpecialistSummaries userId={user.id} workspaceId={data.ecosystem.workspaceId} nodes={data.snapshot.nodes} />
  </div>;
}
