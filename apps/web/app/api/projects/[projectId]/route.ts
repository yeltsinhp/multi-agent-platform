import { z } from "zod";
import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { getProject, updateProject } from "@/lib/server/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    const workspaceId = z.string().min(1).parse(
      new URL(request.url).searchParams.get("workspaceId"),
    );
    return Response.json(await getProject(user.id, workspaceId, projectId));
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { projectId }, body] = await Promise.all([
      requireApiUser(request),
      context.params,
      request.json() as Promise<unknown>,
    ]);
    const workspaceId = z.string().min(1).parse(
      new URL(request.url).searchParams.get("workspaceId"),
    );
    return Response.json(
      await updateProject(user.id, workspaceId, projectId, body),
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
