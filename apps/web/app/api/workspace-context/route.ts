import { z } from "zod";
import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import {
  getActiveWorkspace,
  invalidateWorkspaceContext,
  setActiveWorkspace,
} from "@/lib/server/workspace-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    return Response.json(await getActiveWorkspace(user.id));
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    const { workspaceId } = z.object({
      workspaceId: z.string().min(1).max(100),
    }).strict().parse(await request.json());
    return Response.json(await setActiveWorkspace(user.id, workspaceId));
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    await invalidateWorkspaceContext(user.id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
