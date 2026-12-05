"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface AnalysisLiveProps {
  workspaceId: string;
  projectId: string;
  analysisId: string;
  initialStatus: string;
  owner: boolean;
  mode: "LOCAL_INVENTORY" | "INTELLIGENT";
  errorCode: string | null;
}

const terminal = new Set(["COMPLETED", "PARTIAL", "FAILED", "CANCELLED", "BLOCKED"]);

export function AnalysisLive(props: AnalysisLiveProps) {
  const router = useRouter();
  const [status, setStatus] = useState(props.initialStatus);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (terminal.has(status)) return;
    const timer = setInterval(() => {
      void fetch(
        `/api/projects/${props.projectId}/analyses/${props.analysisId}?workspaceId=${props.workspaceId}`,
        { cache: "no-store" },
      ).then(async (response) => {
        if (!response.ok) return;
        const body = await response.json() as { status: string };
        setStatus(body.status);
        router.refresh();
      });
    }, 2_500);
    return () => clearInterval(timer);
  }, [props.analysisId, props.projectId, props.workspaceId, router, status]);

  async function cancel() {
    setPending(true);
    const response = await fetch(
      `/api/projects/${props.projectId}/analyses/${props.analysisId}/cancel?workspaceId=${props.workspaceId}`,
      { method: "POST" },
    );
    if (response.ok) {
      const body = await response.json() as { status: string };
      setStatus(body.status);
      router.refresh();
    }
    setPending(false);
  }

  async function review(action: "confirm" | "retry" | "resume") {
    setPending(true);
    setMessage("");
    try {
      const collection = `/api/projects/${props.projectId}/analyses`;
      const endpoint = `${collection}/${props.analysisId}`;
      const response = await fetch(action === "retry" ? collection
        : `${endpoint}${action === "confirm" ? "/confirm" : ""}?workspaceId=${props.workspaceId}`, {
        method: action === "resume" ? "PATCH" : "POST",
        ...(action === "retry" ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspaceId: props.workspaceId, mode: props.mode }),
        } : {}),
      });
      const result = await response.json() as { error?: string; id?: string };
      if (!response.ok) setMessage(result.error ?? "No fue posible completar la operación.");
      else if (action === "confirm") setMessage("Clasificación confirmada para esta versión.");
      else if (action === "resume") {
        setStatus("PENDING");
        router.refresh();
      }
      else if (result.id !== undefined) router.push(`/dashboard/projects/${props.projectId}/analyses/${result.id}`);
    } catch {
      setMessage("No fue posible contactar al servidor.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <span role="status" aria-label="Estado de ejecución" className="rounded-full bg-muted px-3 py-1 text-sm">{status}</span>
      {props.owner && !terminal.has(status) && (
        <Button disabled={pending} variant="destructive" onClick={() => void cancel()}>
          Cancelar
        </Button>
      )}
      {props.owner && ["FAILED", "CANCELLED", "BLOCKED", "PARTIAL"].includes(status) && (
        <Button disabled={pending} variant="outline" onClick={() => void review("retry")}>Nueva ejecución</Button>
      )}
      {props.owner && status === "BLOCKED" && ["OPENCODE_AUTH", "OPENCODE_RATE_LIMIT",
        "OPENCODE_USAGE_LIMIT", "ENGINE_PAUSED", "ENGINE_NOT_AVAILABLE", "MODEL_CATALOG_UNAVAILABLE",
        "MODEL_INVALID", "MODEL_UNAVAILABLE", "MODEL_DEFAULT_UNAVAILABLE", "MODEL_PROVIDER_NOT_AUTHORIZED"].includes(props.errorCode ?? "") && (
        <Button disabled={pending} variant="outline" onClick={() => void review("resume")}>Reanudar desde el checkpoint</Button>
      )}
      {props.owner && ["COMPLETED", "PARTIAL"].includes(status) && (
        <Button disabled={pending} variant="outline" onClick={() => void review("confirm")}>Confirmar clasificación</Button>
      )}
      {message !== "" && <p role="status">{message}</p>}
    </div>
  );
}
