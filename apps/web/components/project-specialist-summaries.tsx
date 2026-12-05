import Link from "next/link";
import { projectSpecialistSummaries } from "@/lib/server/specialists";

export async function ProjectSpecialistSummaries({ userId, workspaceId, nodes }: {
  userId: string; workspaceId: string; nodes: { projectId: string | null; name: string }[];
}) {
  const projects = nodes.filter((node): node is { projectId: string; name: string } => node.projectId !== null);
  if (projects.length === 0) return null;
  const summaries = await projectSpecialistSummaries(userId, workspaceId, projects.map(({ projectId }) => projectId));
  return <section className="space-y-2">
    <h2 className="text-xl font-semibold">Equipos configurados de los proyectos</h2>
    {projects.map(({ projectId, name }) => <article key={projectId} className="rounded border p-2">
      <Link className="underline" href={`/dashboard/agents?workspaceId=${workspaceId}&projectId=${projectId}`}>{name}</Link>
      {summaries.find((team) => team.projectId === projectId)?.agents.length ? <ul>
        {summaries.find((team) => team.projectId === projectId)?.agents.map((agent, index) =>
          <li key={index}>{agent.name} · {agent.kind} · {agent.objective} · Skills: {agent.skills.join(", ") || "Ninguna"}</li>)}
      </ul> : <p>Sin equipo habilitado.</p>}
    </article>)}
  </section>;
}
