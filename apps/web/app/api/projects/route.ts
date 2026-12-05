import { z } from "zod";
import { requireApiUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { createProject, listProjects } from "@/lib/server/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    const url = new URL(request.url);
    const workspaceId = z.string().min(1).parse(url.searchParams.get("workspaceId"));
    const status = url.searchParams.get("status") === "ARCHIVED"
      ? "ARCHIVED" as const
      : "ACTIVE" as const;
    const search = url.searchParams.get("search");
    return Response.json(await listProjects(user.id, workspaceId, {
      ...(search === null ? {} : { search }),
      status,
    }));
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireApiUser(request);
    return Response.json(
      await createProject(user.id, await request.json()),
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
