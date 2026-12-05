"use client";

import { LoaderCircle, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface WorkspaceDefaults {
  name: string;
  description: string;
  category: string;
}

export function WorkspaceForm({
  workspaceId,
  defaults = { name: "", description: "", category: "" },
}: {
  workspaceId?: string;
  defaults?: WorkspaceDefaults;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const response = await fetch(
      workspaceId === undefined ? "/api/workspaces" : `/api/workspaces/${workspaceId}`,
      {
        method: workspaceId === undefined ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          description: form.get("description"),
          category: form.get("category"),
        }),
      },
    );
    const body = await response.json() as { id?: string; error?: string };
    if (!response.ok || body.id === undefined) {
      setError(body.error ?? "No fue posible guardar el Workspace.");
      setPending(false);
      return;
    }
    router.push(`/dashboard/workspaces/${body.id}`);
    router.refresh();
  }

  return (
    <form className="max-w-2xl space-y-5" onSubmit={submit}>
      <div className="space-y-2">
        <Label htmlFor="name">Nombre</Label>
        <Input id="name" name="name" defaultValue={defaults.name} required minLength={2} maxLength={100} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">Descripción opcional</Label>
        <textarea id="description" name="description" defaultValue={defaults.description} maxLength={500} className="min-h-28 w-full rounded-md border bg-background p-3 text-sm" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="category">Categoría opcional</Label>
        <Input id="category" name="category" list="workspace-categories" defaultValue={defaults.category} maxLength={60} placeholder="PERSONAL, COMPANY o una categoría propia" />
        <datalist id="workspace-categories">
          <option value="PERSONAL" />
          <option value="COMPANY" />
          <option value="TEAM" />
          <option value="CLIENT" />
          <option value="OTHER" />
        </datalist>
        <p className="text-xs text-muted-foreground">Las sugerencias no limitan las categorías permitidas.</p>
      </div>
      {error !== null && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" /> : <Save />}
        {pending ? "Guardando…" : "Guardar Workspace"}
      </Button>
    </form>
  );
}
