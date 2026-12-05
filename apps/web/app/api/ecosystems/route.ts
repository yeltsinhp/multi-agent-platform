import { z } from "zod";
import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { createEcosystem, listEcosystems } from "@/lib/server/ecosystems";
import { toErrorResponse } from "@/lib/server/errors";

function workspace(request: Request) {
  return z.string().min(1).max(150).parse(new URL(request.url).searchParams.get("workspaceId"));
}

export async function GET(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    return Response.json(await listEcosystems(user.id, workspace(request)));
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    return Response.json(await createEcosystem(user.id, workspace(request), await request.json()), { status: 201 });
  } catch (error) { return toErrorResponse(error); }
}
