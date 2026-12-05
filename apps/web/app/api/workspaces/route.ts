import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { createWorkspace, listWorkspaces } from "@/lib/server/workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    const url = new URL(request.url);
    const status = url.searchParams.get("status") === "ARCHIVED"
      ? "ARCHIVED" as const
      : "ACTIVE" as const;
    const search = url.searchParams.get("search");
    const memberships = await listWorkspaces(user.id, {
      ...(search === null ? {} : { search }),
      status,
    });
    return Response.json(memberships);
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    const workspace = await createWorkspace(user.id, await request.json());
    return Response.json(workspace, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
