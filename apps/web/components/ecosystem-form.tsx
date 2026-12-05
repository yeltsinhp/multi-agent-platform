"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function EcosystemForm({ endpoint, submit, payload, children, navigate, compact }: {
  endpoint: string; submit: string; payload: (data: FormData) => unknown; children?: ReactNode;
  navigate?: (result: { id?: string }) => string; compact?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(new FormData(event.currentTarget))),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Operación no disponible");
      if (navigate) router.push(navigate(result));
      router.refresh();
      setMessage("Operación guardada.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Operación no disponible");
    } finally { setPending(false); }
  }
  return <form onSubmit={send} className={compact ? "inline-flex flex-wrap items-center gap-2" : "space-y-3 rounded-md border p-4"}>
    {children}
    <Button disabled={pending} variant="outline">{pending ? "Guardando…" : submit}</Button>
    {message && <p role="status">{message}</p>}
  </form>;
}

export function EcosystemFields({ initial }: { initial?: { name: string; slug: string; description: string | null; purpose: string | null } }) {
  return <>
    <TextInput label="Nombre" name="name" value={initial?.name} required />
    <TextInput label="Slug" name="slug" value={initial?.slug} required />
    <TextInput label="Descripción" name="description" value={initial?.description ?? ""} />
    <TextInput label="Propósito" name="purpose" value={initial?.purpose ?? ""} />
  </>;
}

export function TextInput({ label, name, value, required }: { label: string; name: string; value?: string | undefined; required?: boolean }) {
  return <label className="block">{label}
    <input className="ml-2 rounded border bg-background px-2 py-1" name={name} defaultValue={value} required={required} />
  </label>;
}

export function NewEcosystem({ workspaceId }: { workspaceId: string }) {
  return <EcosystemForm endpoint={`/api/ecosystems?workspaceId=${encodeURIComponent(workspaceId)}`}
    submit="Crear" payload={Object.fromEntries} navigate={({ id }) => `/dashboard/ecosystems/${id}`}>
    <EcosystemFields />
  </EcosystemForm>;
}
