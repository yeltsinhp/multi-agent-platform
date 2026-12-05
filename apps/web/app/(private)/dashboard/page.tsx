import {
  Archive,
  FolderKanban,
  MapPin,
  Plus,
  ScanSearch,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { getRequiredSession } from "@/lib/session";
import { getDashboardMetrics } from "@/lib/server/metrics";
import { specialistMetrics } from "@/lib/server/specialists";
import { collaborationMetrics } from "@/lib/server/collaboration";
import { orchestrationMetrics } from "@/lib/server/orchestration";

export const metadata = { title: "Panel" };

export default async function DashboardPage() {
  const session = await getRequiredSession();
  const metrics = await getDashboardMetrics(session.user.id);
  const team = metrics.activeWorkspace ? await specialistMetrics(metrics.activeWorkspace.id) : null;
  const collaboration = metrics.activeWorkspace ? await collaborationMetrics(session.user.id, metrics.activeWorkspace.id) : null;
  const orchestration = metrics.activeWorkspace ? await orchestrationMetrics(session.user.id, metrics.activeWorkspace.id) : null;
  const values = [
    { label: "Workspaces accesibles", value: metrics.workspaceCount, icon: UsersRound },
    { label: "Proyectos activos", value: metrics.activeProjects, icon: FolderKanban },
    { label: "Pendientes de análisis", value: metrics.pendingAnalysis, icon: ScanSearch },
    { label: "Ubicación no verificada", value: metrics.pendingVerification, icon: MapPin },
    { label: "Proyectos archivados", value: metrics.archivedProjects, icon: Archive },
  ];

  return (
    <div className="space-y-8">
      <section>
        <Badge className="mb-3 border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300">
          Fase 07
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight">Gestión universal de proyectos</h1>
        <p className="mt-2 text-muted-foreground">
          {metrics.activeWorkspace === null
            ? "Selecciona o crea un Workspace para comenzar."
            : `Workspace activo: ${metrics.activeWorkspace.name}`}
        </p>
      </section>
      {collaboration && <section className="rounded border p-4" aria-label="Métricas de colaboración">
        <h2 className="font-semibold">Tareas y Blackboard</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries(collaboration).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>}
      {orchestration && <section className="rounded border p-4" aria-label="Métricas de orquestación">
        <h2 className="font-semibold">Orquestación</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries(orchestration).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>}
      {team && <section className="rounded border p-4" aria-label="Métricas de especialistas">
        <h2 className="font-semibold">Equipos y skills</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries({ "Agentes configurados": team.configured, "Agentes principales": team.primary,
            Subagentes: team.subagents, "Agentes habilitados": team.active, "Skills disponibles": team.skills,
            "Skills asignadas": team.links, "Proyectos con equipo": team.teams,
            "Proyectos sin equipo": Math.max(0, metrics.activeProjects - team.teams),
            "Recomendaciones pendientes": team.pending }).map(([label, value]) =>
            <div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
      </section>}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {values.map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <Icon className="size-5 text-primary" aria-hidden="true" />
              <CardDescription>{label}</CardDescription>
            </CardHeader>
            <CardContent><p className="text-3xl font-semibold">{value}</p></CardContent>
          </Card>
        ))}
      </section>
      {metrics.workspaceCount === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <UsersRound className="mb-4 size-8 text-muted-foreground" />
            <h2 className="font-semibold">Crea tu primer Workspace</h2>
            <p className="mb-5 mt-2 text-sm text-muted-foreground">Puede representar un equipo, cliente, espacio personal o cualquier agrupación.</p>
            <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" href="/dashboard/workspaces/new"><Plus className="size-4" /> Crear Workspace</Link>
          </CardContent>
        </Card>
      ) : metrics.activeWorkspace !== null && metrics.activeProjects === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <FolderKanban className="mb-4 size-8 text-muted-foreground" />
            <h2 className="font-semibold">Registra el primer proyecto</h2>
            <p className="mb-5 mt-2 text-sm text-muted-foreground">Puede ser nuevo, existente, sin Git o de tecnología desconocida.</p>
            <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" href="/dashboard/projects/new"><Plus className="size-4" /> Registrar proyecto</Link>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
