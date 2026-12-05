import { z } from "zod";
import { requireAnalyzerUser as requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { confirmDetectedClassification } from "@/lib/server/project-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ projectId: string; analysisId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId, analysisId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    const workspaceId = z.string().min(1).parse(
      new URL(request.url).searchParams.get("workspaceId"),
    );
    return Response.json(
      await confirmDetectedClassification(
        user.id,
        workspaceId,
        projectId,
        analysisId,
      ),
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
