import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { archiveWorkspace } from "@/lib/server/workspaces";

export const runtime = "nodejs";
type Context = { params: Promise<{ workspaceId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const [user, { workspaceId }] = await Promise.all([
      requireApiUser(request),
      context.params,
    ]);
    return Response.json(await archiveWorkspace(user.id, workspaceId));
  } catch (error) {
    return toErrorResponse(error);
  }
}
