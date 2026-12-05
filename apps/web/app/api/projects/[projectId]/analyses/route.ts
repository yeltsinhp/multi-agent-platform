import { z } from "zod";
import { requireAnalyzerUser as requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import {
  listProjectAnalyses,
  startProjectAnalysis,
} from "@/lib/server/project-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ projectId: string }> };
const startSchema = z.object({
  workspaceId: z.string().min(1),
  mode: z.enum(["LOCAL_INVENTORY", "INTELLIGENT"]),
}).strict();

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    const workspaceId = z.string().min(1).parse(
      new URL(request.url).searchParams.get("workspaceId"),
    );
    return Response.json(
      await listProjectAnalyses(user.id, workspaceId, projectId),
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId }, body] = await Promise.all([
      requireApiUser(request),
      context.params,
      request.json() as Promise<unknown>,
    ]);
    const data = startSchema.parse(body);
    return Response.json(await startProjectAnalysis(user.id, {
      ...data,
      projectId,
    }), { status: 202 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
