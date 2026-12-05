import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { getWorkspace, updateWorkspace } from "@/lib/server/workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { workspaceId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    return Response.json(await getWorkspace(user.id, workspaceId));
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { workspaceId }, body] = await Promise.all([
      requireApiUser(request),
      context.params,
      request.json(),
    ]);
    return Response.json(await updateWorkspace(user.id, workspaceId, body));
  } catch (error) {
    return toErrorResponse(error);
  }
}
