import { Bot, FolderKanban, LayoutDashboard, Network, Settings, UsersRound } from "lucide-react";
import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceSelector } from "@/components/workspace-selector";
import { getRequiredSession } from "@/lib/session";
import { getActiveWorkspace } from "@/lib/server/workspace-context";
import { listWorkspaces } from "@/lib/server/workspaces";

export const dynamic = "force-dynamic";

export default async function PrivateLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await getRequiredSession();
  const [memberships, activeWorkspace] = await Promise.all([
    listWorkspaces(session.user.id),
    getActiveWorkspace(session.user.id),
  ]);

  return (
    <div className="min-h-screen">
      <header className="border-b bg-card/85 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-4 px-5">
          <Link className="flex items-center gap-2 font-semibold" href="/dashboard">
            <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
              <Bot className="size-5" aria-hidden="true" />
            </span>
            <span className="hidden sm:inline">Multi-Agent Platform</span>
          </Link>
          <nav className="ml-auto flex items-center gap-1" aria-label="Navegación principal">
            <Link className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted" href="/dashboard">
              <LayoutDashboard className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Panel</span>
            </Link>
            <Link className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted" href="/dashboard/workspaces">
              <UsersRound className="size-4" aria-hidden="true" />
              <span className="hidden lg:inline">Workspaces</span>
            </Link>
            <Link className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted" href="/dashboard/projects">
              <FolderKanban className="size-4" aria-hidden="true" />
              <span className="hidden lg:inline">Proyectos</span>
            </Link>
            <Link className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted" href="/dashboard/ecosystems" aria-label="Ecosistemas">
              <Network className="size-4" aria-hidden="true" />
              <span className="hidden lg:inline">Ecosistemas</span>
            </Link>
            <Link className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted" href="/settings">
              <Settings className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Ajustes</span>
            </Link>
            <Link className="rounded-md px-2 py-2 text-sm hover:bg-muted" href="/dashboard/agents">Agentes</Link>
            <Link className="rounded-md px-2 py-2 text-sm hover:bg-muted" href="/dashboard/skills">Skills</Link>
            <Link className="rounded-md px-2 py-2 text-sm hover:bg-muted" href="/dashboard/tasks">Tareas</Link>
            <Link className="rounded-md px-2 py-2 text-sm hover:bg-muted" href="/dashboard/settings/ai">Proveedores IA</Link>
            <ThemeToggle />
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-10">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Sesión de {session.user.email}</p>
          <WorkspaceSelector
            activeId={activeWorkspace?.id ?? null}
            workspaces={memberships.map(({ workspace }) => ({
              id: workspace.id,
              name: workspace.name,
            }))}
          />
        </div>
        {children}
      </main>
    </div>
  );
}
