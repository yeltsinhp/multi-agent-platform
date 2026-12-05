"use client";

import { EcosystemForm, TextInput } from "./ecosystem-form";
import type { readProviderManager } from "@/lib/server/provider-manager";

export function RecoverWork({ workspaceId, executionId }: { workspaceId: string; executionId: string }) {
  return <EcosystemForm endpoint={`/api/providers?workspaceId=${encodeURIComponent(workspaceId)}`} compact
    submit="Autorizar recuperación individual" payload={() => ({ action: "recoverWork", executionId })} />;
}

export function ConnectionProfiles({ workspaceId, profiles, owner }: {
  workspaceId: string; profiles: Awaited<ReturnType<typeof readProviderManager>>["profiles"]; owner: boolean;
}) {
  const endpoint = `/api/providers?workspaceId=${encodeURIComponent(workspaceId)}`;
  const values = (form: FormData) => ({ name: form.get("name"), providerId: form.get("provider"),
    preferredModel: form.get("model") || null });
  return <section aria-label="Perfiles descriptivos" className="space-y-3">
    <h2 className="text-xl font-semibold">Perfiles descriptivos</h2>
    <p>Etiquetas como ChatGPT Plus o ChatGPT Pro son informativas. No modifican la autenticación de OpenCode.</p>
    {owner && <EcosystemForm endpoint={endpoint} submit="Crear perfil" payload={(form) => ({ action: "create", ...values(form) })}>
      <TextInput label="Nombre descriptivo" name="name" required />
      <TextInput label="Proveedor" name="provider" required />
      <TextInput label="Modelo preferido" name="model" />
    </EcosystemForm>}
    {profiles.map((profile) => <article key={profile.id} className="rounded border p-3">
      <h3>{profile.name}</h3>
      <p>{profile.providerId} · {profile.preferredModel ?? "Heredado"} · {profile.selected ? "Perfil seleccionado" : "Sin seleccionar"}</p>
      {owner && <>
        <EcosystemForm endpoint={endpoint} submit="Guardar perfil" payload={(form) => ({ action: "edit", id: profile.id, ...values(form) })}>
          <TextInput label="Nombre del perfil" name="name" value={profile.name} required />
          <TextInput label="Proveedor del perfil" name="provider" value={profile.providerId} required />
          <TextInput label="Preferencia del perfil" name="model" value={profile.preferredModel ?? ""} />
        </EcosystemForm>
        {!profile.selected && <EcosystemForm endpoint={endpoint} submit="Seleccionar perfil" compact payload={() => ({ action: "select", id: profile.id })} />}
        <EcosystemForm endpoint={endpoint} submit="Archivar perfil" compact payload={() => ({ action: "archive", id: profile.id })} />
      </>}
    </article>)}
  </section>;
}
