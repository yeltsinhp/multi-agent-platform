import { notFound } from "next/navigation";
import { getRequiredSession } from "@/lib/session";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { getTask } from "@/lib/server/collaboration";
import { ServiceError } from "@/lib/server/errors";
import { TaskBoard } from "@/components/collaboration";
import { OrchestrationPanel } from "@/components/orchestration";
import { listOrchestration } from "@/lib/server/orchestration";

export default async function TaskPage({ params, searchParams }: {
  params: Promise<{ taskId: string }>; searchParams: Promise<{ workspaceId?: string }>;
}) {
  const { user } = await getRequiredSession();
  const { taskId } = await params;
  const workspaceId = (await searchParams).workspaceId ?? (await getActiveWorkspace(user.id))?.id;
  if (!workspaceId) notFound();
  const data = await getTask(user.id, workspaceId, taskId).catch((error) => {
    if (error instanceof ServiceError && error.status < 500) notFound();
    throw error;
  });
  const plans = await listOrchestration(user.id, workspaceId, taskId);
  return <><TaskBoard data={data} /><OrchestrationPanel plans={plans} owner={data.role === "OWNER"}
    taskId={taskId} workspaceId={workspaceId} fixtureEnabled={process.env.MAP_ORCHESTRATION_FIXTURES === "1"} /></>;
}
