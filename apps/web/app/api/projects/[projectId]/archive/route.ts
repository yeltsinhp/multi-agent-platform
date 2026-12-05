import { z } from "zod";
import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { archiveProject } from "@/lib/server/projects";

export const runtime = "nodejs";
type Context = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    const workspaceId = z.string().min(1).parse(
      new URL(request.url).searchParams.get("workspaceId"),
    );
    return Response.json(await archiveProject(user.id, workspaceId, projectId));
  } catch (error) {
    return toErrorResponse(error);
  }
}
