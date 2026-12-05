"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

interface AnalyzerPanelProps {
  workspaceId: string;
  projectId: string;
  owner: boolean;
  access: {
    status: string;
    machineName: string;
    platform: string;
    grantStatus: string | null;
    allowAiProcessing: boolean;
    scopes: string[];
    authorizedAt: string | null;
  } | null;
}

export function AnalyzerPanel({
  workspaceId,
  projectId,
  owner,
  access,
}: AnalyzerPanelProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestAccess(requestAiProcessing: boolean) {
    setPending(true);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}/access`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId, requestAiProcessing }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "No fue posible solicitar acceso.");
    else router.refresh();
    setPending(false);
  }

  async function revoke() {
    setPending(true);
    const response = await fetch(
      `/api/projects/${projectId}/access?workspaceId=${workspaceId}`,
      { method: "DELETE" },
    );
    if (!response.ok) {
      const body = await response.json() as { error?: string };
      setError(body.error ?? "No fue posible revocar.");
    } else router.refresh();
    setPending(false);
  }

  async function start(mode: "LOCAL_INVENTORY" | "INTELLIGENT") {
    setPending(true);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}/analyses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId, mode }),
    });
    const body = await response.json() as { id?: string; error?: string };
    if (!response.ok || body.id === undefined) {
      setError(body.error ?? "No fue posible iniciar el análisis.");
      setPending(false);
      return;
    }
    router.push(`/dashboard/projects/${projectId}/analyses/${body.id}`);
  }

  const active = access?.status === "VERIFIED" && access.grantStatus === "ACTIVE";
  return (
    <div className="space-y-4 text-sm">
      {access === null ? (
        <p className="text-muted-foreground">
          No existe una identidad local asociada. Ejecute primero
          <code className="ml-1 rounded bg-muted px-1">npm run machine:register</code>.
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <p><span className="text-muted-foreground">Máquina:</span> {access.machineName} ({access.platform})</p>
          <p><span className="text-muted-foreground">Verificación:</span> {access.status}</p>
          <p><span className="text-muted-foreground">Autorización:</span> {access.grantStatus ?? "NO_SOLICITADA"}</p>
          <p><span className="text-muted-foreground">Fecha:</span> {access.authorizedAt ?? "—"}</p>
          {active && <p className="sm:col-span-2"><span className="text-muted-foreground">Alcance:</span> {access.scopes.join(", ")}</p>}
        </div>
      )}
      {access?.grantStatus === "REQUESTED" && (
        <div className="rounded-md border p-3">
          <p className="font-medium">Aprobación local pendiente</p>
          <p className="mt-1 text-muted-foreground">
            La solicitud web no concede acceso. En PowerShell, revise el proyecto y ejecute:
          </p>
          <code className="mt-2 block overflow-x-auto rounded bg-muted p-2">
            npm run access:authorize -- --project {projectId}
          </code>
          <p className="mt-2 text-muted-foreground">
            Añada <code>--allow-ai</code> solo si autoriza transmitir fragmentos sanitizados al proveedor configurado.
          </p>
          <p className="mt-2 text-muted-foreground">Use <code>--verify-only</code> para verificar sin conceder acceso.</p>
          {owner && <Button disabled={pending} variant="outline" onClick={() => void revoke()}>Retirar solicitud</Button>}
        </div>
      )}
      {owner && !active && access?.grantStatus !== "REQUESTED" && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => void requestAccess(false)}>
            Solicitar inventario local
          </Button>
          <Button disabled={pending} variant="outline" onClick={() => void requestAccess(true)}>
            Solicitar análisis inteligente
          </Button>
        </div>
      )}
      {owner && active && (
        <div className="space-y-3">
          <div className="rounded-md border p-3 text-muted-foreground">
            El inventario es local. El modo inteligente usa OpenCode y solo transmite evidencias
            sanitizadas; nunca concede a OpenCode acceso a la ruta registrada.
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} onClick={() => void start("LOCAL_INVENTORY")}>
              Ejecutar inventario local
            </Button>
            <Button
              disabled={pending || !access.allowAiProcessing}
              variant="outline"
              onClick={() => void start("INTELLIGENT")}
            >
              Análisis inteligente
            </Button>
            <Button disabled={pending} variant="destructive" onClick={() => void revoke()}>
              Revocar acceso
            </Button>
          </div>
        </div>
      )}
      {!owner && <p className="text-muted-foreground">MEMBER puede consultar informes, pero no iniciar ni revocar análisis.</p>}
      {error !== null && <p className="text-destructive">{error}</p>}
    </div>
  );
}
