import Link from "next/link";
import { getRequiredSession } from "@/lib/session";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { listTasks } from "@/lib/server/collaboration";
import { TaskCreate } from "@/components/collaboration";

export default async function TasksPage() {
  const { user } = await getRequiredSession();
  const workspace = await getActiveWorkspace(user.id);
  if (!workspace) return <p>Selecciona un Workspace activo.</p>;
  const data = await listTasks(user.id, workspace.id);
  return <section className="space-y-4">
    <h1 className="text-3xl font-semibold">Tareas</h1>
    {data.role === "OWNER" && <TaskCreate workspaceId={workspace.id} data={data} />}
    {data.tasks.length === 0 && <p>Sin tareas registradas.</p>}
    <ul>{data.tasks.map((task) => <li key={task.id}><Link className="underline"
      href={`/dashboard/tasks/${task.id}?workspaceId=${workspace.id}`}>{task.title}</Link> · {task.status}</li>)}</ul>
  </section>;
}
