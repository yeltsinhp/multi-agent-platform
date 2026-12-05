import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { getEcosystemAnalysis } from "@/lib/server/ecosystems";
import { toErrorResponse } from "@/lib/server/errors";

export async function GET(request: Request, { params }: { params: Promise<{ ecosystemId: string; analysisId: string }> }) {
  try {
    const user = await requireAnalyzerUser(request);
    const { ecosystemId, analysisId } = await params;
    return Response.json(await getEcosystemAnalysis(user.id, ecosystemId, analysisId));
  } catch (error) { return toErrorResponse(error); }
}
