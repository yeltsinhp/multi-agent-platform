import Link from "next/link";
import { notFound } from "next/navigation";
import { getRequiredSession } from "@/lib/session";
import { getEcosystem, getEcosystemAnalysis } from "@/lib/server/ecosystems";
import { ServiceError } from "@/lib/server/errors";
import { EcosystemAnalysisView } from "@/components/ecosystem-analysis-view";
import { ProjectSpecialistSummaries } from "@/components/project-specialist-summaries";
import { graphSnapshot } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import { z } from "zod";

export default async function EcosystemAnalysisPage({ params }: { params: Promise<{ ecosystemId: string; analysisId: string }> }) {
  const { user } = await getRequiredSession();
  const { ecosystemId, analysisId } = await params;
  const [detail, analysis] = await Promise.all([getEcosystem(user.id, ecosystemId), getEcosystemAnalysis(user.id, ecosystemId, analysisId)])
    .catch((error: unknown) => {
      if (error instanceof ServiceError && error.status < 500) notFound();
      throw error;
    });
  const result = z.object({ impact: z.array(z.object({ origin: z.string(), direct: z.array(z.object({ id: z.string() })),
    transitive: z.array(z.object({ id: z.string() })) })) }).safeParse(analysis.result).data;
  const impacted = new Set(result?.impact.flatMap(({ origin, direct, transitive }) => [origin, ...direct.map(({ id }) => id), ...transitive.map(({ id }) => id)]));
  return <article className="space-y-4">
    <Link className="underline" href={`/dashboard/ecosystems/${ecosystemId}`}>{detail.ecosystem.name}</Link>
    <h1 className="text-3xl font-semibold">{analysis.kind === "IMPACT" ? "Informe de impacto" : "Informe del ecosistema"}</h1>
    {detail.history.find(({ id }) => id === analysisId)?.outdated && <p>Informe potencialmente obsoleto.</p>}
    <EcosystemAnalysisView analysis={analysis} editable={detail.role === "OWNER" && detail.ecosystem.status === "ACTIVE"} />
    {analysis.kind === "IMPACT" && impacted.size > 0 && <ProjectSpecialistSummaries userId={user.id}
      workspaceId={analysis.workspaceId} nodes={graphSnapshot.parse(analysis.snapshot).nodes.filter(({ id }) => impacted.has(id))} />}
  </article>;
}
