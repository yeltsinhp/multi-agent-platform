"use client";

import type { OpenCodeDiagnostic as Diagnostic } from "@multi-agent-platform/opencode-adapter/diagnostic";
import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const labels: Record<Diagnostic["status"], string> = {
  CONNECTED: "Conectado",
  DISCONNECTED: "Desconectado",
  NOT_CONFIGURED: "No configurado",
  ERROR: "Error",
};

export function OpenCodeDiagnostic() {
  const [diagnostic, setDiagnostic] = useState<Diagnostic | null>(null);
  const [pending, setPending] = useState(false);

  async function check() {
    setPending(true);
    try {
      const response = await fetch("/api/diagnostics/opencode", {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("diagnostic-failed");
      setDiagnostic(await response.json() as Diagnostic);
    } catch {
      setDiagnostic({
        status: "ERROR",
        version: null,
        checkedAt: new Date().toISOString(),
        message: "No fue posible completar la comprobación.",
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge
          className={diagnostic?.status === "CONNECTED"
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            : ""}
        >
          {diagnostic?.status === "CONNECTED"
            ? <CircleCheck className="mr-1 size-3" aria-hidden="true" />
            : <CircleAlert className="mr-1 size-3" aria-hidden="true" />}
          {diagnostic === null ? "Sin comprobar" : labels[diagnostic.status]}
        </Badge>
        {diagnostic?.version !== null && diagnostic?.version !== undefined && (
          <span className="font-mono text-sm">v{diagnostic.version}</span>
        )}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {diagnostic?.message
          ?? "Comprueba el servicio local sin iniciar sesiones ni consumir modelos."}
      </p>
      {diagnostic !== null && (
        <p className="text-xs text-muted-foreground">
          Última comprobación: {new Date(diagnostic.checkedAt).toLocaleString("es")}
        </p>
      )}
      <Button type="button" variant="outline" onClick={check} disabled={pending}>
        {pending
          ? <LoaderCircle className="animate-spin" aria-hidden="true" />
          : <RefreshCw aria-hidden="true" />}
        {pending ? "Comprobando…" : "Comprobar conexión"}
      </Button>
    </div>
  );
}
