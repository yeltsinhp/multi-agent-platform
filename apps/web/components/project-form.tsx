"use client";

import { LoaderCircle, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ProjectDefaults {
  name: string;
  description: string;
  projectPurpose: string;
  localPath: string;
  lifecycleStage: "EXISTING" | "NEW" | "MIGRATING" | "UNKNOWN";
  declaredArchitecture: string;
  architectureTags: string;
}

export function ProjectForm({
  projectId,
  workspaceId,
  workspaces,
  defaults = {
    name: "",
    description: "",
    projectPurpose: "",
    localPath: "",
    lifecycleStage: "UNKNOWN",
    declaredArchitecture: "",
    architectureTags: "",
  },
}: {
  projectId?: string;
  workspaceId: string;
  workspaces: readonly { id: string; name: string }[];
  defaults?: ProjectDefaults;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const selectedWorkspaceId = String(form.get("workspaceId"));
    const payload = {
      ...(projectId === undefined ? { workspaceId: selectedWorkspaceId } : {}),
      name: form.get("name"),
      description: form.get("description"),
      projectPurpose: form.get("projectPurpose"),
      localPath: form.get("localPath"),
      lifecycleStage: form.get("lifecycleStage"),
      declaredArchitecture: form.get("declaredArchitecture"),
      architectureTags: String(form.get("architectureTags"))
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    };
    const endpoint = projectId === undefined
      ? "/api/projects"
      : `/api/projects/${projectId}?workspaceId=${encodeURIComponent(workspaceId)}`;
    const response = await fetch(endpoint, {
      method: projectId === undefined ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json() as { id?: string; error?: string };
    if (!response.ok || body.id === undefined) {
      setError(body.error ?? "No fue posible guardar el proyecto.");
      setPending(false);
      return;
    }
    if (projectId === undefined) {
      const contextResponse = await fetch("/api/workspace-context", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: selectedWorkspaceId }),
      });
      if (!contextResponse.ok) {
        setError("El proyecto se creó, pero no fue posible activar su Workspace.");
        setPending(false);
        return;
      }
    }
    router.push(`/dashboard/projects/${body.id}`);
    router.refresh();
  }

  return (
    <form className="max-w-3xl space-y-5" onSubmit={submit}>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="workspaceId">Workspace</Label>
          <select id="workspaceId" name="workspaceId" defaultValue={workspaceId} disabled={projectId !== undefined} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
            {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select>
          {projectId !== undefined && <p className="text-xs text-muted-foreground">El Workspace propietario no puede cambiarse.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="name">Nombre del proyecto</Label>
          <Input id="name" name="name" defaultValue={defaults.name} required minLength={2} maxLength={120} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="localPath">Ruta local declarada</Label>
        <Input id="localPath" name="localPath" defaultValue={defaults.localPath} required placeholder="C:\dev\mi-proyecto" />
        <p className="text-xs text-muted-foreground">Solo se valida la sintaxis. No se accede, crea, mueve ni verifica el directorio.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">Descripción opcional</Label>
        <textarea id="description" name="description" defaultValue={defaults.description} maxLength={1000} className="min-h-24 w-full rounded-md border bg-background p-3 text-sm" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="projectPurpose">Objetivo opcional</Label>
        <textarea id="projectPurpose" name="projectPurpose" defaultValue={defaults.projectPurpose} maxLength={1000} className="min-h-24 w-full rounded-md border bg-background p-3 text-sm" />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="lifecycleStage">Etapa declarada</Label>
          <select id="lifecycleStage" name="lifecycleStage" defaultValue={defaults.lifecycleStage} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
            <option value="UNKNOWN">Desconocida</option>
            <option value="EXISTING">Existente</option>
            <option value="NEW">Nuevo / directorio vacío</option>
            <option value="MIGRATING">En migración</option>
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="declaredArchitecture">Arquitectura declarada opcional</Label>
          <Input id="declaredArchitecture" name="declaredArchitecture" defaultValue={defaults.declaredArchitecture} maxLength={120} placeholder="Libre y personalizable" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="architectureTags">Características arquitectónicas opcionales</Label>
        <Input id="architectureTags" name="architectureTags" defaultValue={defaults.architectureTags} placeholder="MONOLITH, REST_API, SSR" />
        <p className="text-xs text-muted-foreground">Hasta 12 etiquetas separadas por comas. Sin datos, queda “Detectar automáticamente durante el análisis”.</p>
      </div>
      <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
        La ruta quedará registrada como no verificada y no autorizada para análisis. Git, lenguaje y framework no son obligatorios.
      </div>
      {error !== null && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" /> : <Save />}
        {pending ? "Guardando…" : "Guardar proyecto"}
      </Button>
    </form>
  );
}
