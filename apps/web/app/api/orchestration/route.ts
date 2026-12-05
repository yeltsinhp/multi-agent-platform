import { z } from "zod";
import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { changeOrchestration, listOrchestration } from "@/lib/server/orchestration";
import { toErrorResponse } from "@/lib/server/errors";

const id = z.string().min(1).max(150);

export async function GET(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const params = new URL(request.url).searchParams;
    return Response.json(await listOrchestration(user.id, id.parse(params.get("workspaceId")), id.parse(params.get("taskId"))));
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const params = new URL(request.url).searchParams;
    return Response.json(await changeOrchestration(user.id, id.parse(params.get("workspaceId")), await request.json()));
  } catch (error) { return toErrorResponse(error); }
}
