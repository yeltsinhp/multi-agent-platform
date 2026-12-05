import { z } from "zod";
import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { changeTask, getTask, listTasks } from "@/lib/server/collaboration";
import { toErrorResponse } from "@/lib/server/errors";

const id = z.string().min(1).max(150);

export async function GET(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const params = new URL(request.url).searchParams;
    const workspaceId = id.parse(params.get("workspaceId"));
    const taskId = params.get("taskId");
    return Response.json(taskId ? await getTask(user.id, workspaceId, id.parse(taskId)) : await listTasks(user.id, workspaceId));
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const workspaceId = id.parse(new URL(request.url).searchParams.get("workspaceId"));
    return Response.json(await changeTask(user.id, workspaceId, await request.json()));
  } catch (error) { return toErrorResponse(error); }
}
