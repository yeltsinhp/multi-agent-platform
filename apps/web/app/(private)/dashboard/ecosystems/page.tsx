import Link from "next/link";
import { getRequiredSession } from "@/lib/session";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { listEcosystems } from "@/lib/server/ecosystems";

export default async function EcosystemsPage() {
  const { user } = await getRequiredSession();
  const workspace = await getActiveWorkspace(user.id);
  const ecosystems = workspace ? await listEcosystems(user.id, workspace.id) : [];
  return <section className="space-y-5">
    <h1 className="text-3xl font-semibold">Ecosistemas</h1>
    {workspace?.role === "OWNER" && <Link href="/dashboard/ecosystems/new" className="underline">Crear ecosistema</Link>}
    {ecosystems.length === 0 && <p>{workspace ? "Aún no hay ecosistemas." : "Selecciona un Workspace activo."}</p>}
    {ecosystems.map((item) => <article key={item.id} className="space-y-1 rounded-md border p-4">
      <Link href={`/dashboard/ecosystems/${item.id}`} className="font-medium underline">{item.name}</Link>
      <p>{item.description}</p>
      <p>{item.status} · {item.nodes.filter(({ kind }) => kind === "PROJECT").length} proyectos · {item.nodes.filter(({ kind }) => kind === "EXTERNAL").length} sistemas externos · {item.relationCount} relaciones</p>
      <p>Último análisis: {item.analyses[0]?.status ?? "Sin análisis"}</p>
    </article>)}
  </section>;
}
