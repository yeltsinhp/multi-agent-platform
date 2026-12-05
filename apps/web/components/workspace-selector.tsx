"use client";

import { Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface WorkspaceOption {
  id: string;
  name: string;
}

export function WorkspaceSelector({
  activeId,
  workspaces,
}: {
  activeId: string | null;
  workspaces: readonly WorkspaceOption[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <div className="flex items-center gap-2">
      <label className="sr-only" htmlFor="active-workspace">Workspace activo</label>
      <select
        id="active-workspace"
        className="h-9 max-w-48 rounded-md border bg-background px-2 text-sm"
        value={activeId ?? ""}
        disabled={pending}
        onChange={async (event) => {
          const workspaceId = event.target.value;
          if (workspaceId === "") return;
          setPending(true);
          const response = await fetch("/api/workspace-context", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ workspaceId }),
          });
          if (response.ok) {
            router.push("/dashboard");
            router.refresh();
          } else {
            setPending(false);
          }
        }}
      >
        <option value="">Sin Workspace activo</option>
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
        ))}
      </select>
      {pending && <RefreshCw className="size-4 animate-spin" aria-hidden="true" />}
      <Link
        className="grid size-9 place-items-center rounded-md border hover:bg-muted"
        href="/dashboard/workspaces/new"
        aria-label="Crear Workspace"
      >
        <Plus className="size-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
