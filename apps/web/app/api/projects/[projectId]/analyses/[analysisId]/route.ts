import { z } from "zod";
import { requireAnalyzerUser as requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { getProjectAnalysis, resumeBlockedAnalysis } from "@/lib/server/project-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ projectId: string; analysisId: string }> };

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId, analysisId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    const workspaceId = z.string().min(1).parse(
      new URL(request.url).searchParams.get("workspaceId"),
    );
    return Response.json(
      await getProjectAnalysis(user.id, workspaceId, projectId, analysisId),
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId, analysisId }] = await Promise.all([requireApiUser(request), context.params]);
    const workspaceId = z.string().min(1).max(100).parse(new URL(request.url).searchParams.get("workspaceId"));
    return Response.json(await resumeBlockedAnalysis(user.id, workspaceId, projectId, analysisId), { status: 202 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
