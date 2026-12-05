"use client";

import { Archive } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function ArchiveButton({
  endpoint,
  redirectTo,
  label,
}: {
  endpoint: string;
  redirectTo: string;
  label: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <Button
        variant="destructive"
        disabled={pending}
        onClick={async () => {
          if (!window.confirm(`¿Archivar ${label}? Esta fase no permite eliminación física.`)) {
            return;
          }
          setPending(true);
          setError(null);
          const response = await fetch(endpoint, { method: "POST" });
          if (!response.ok) {
            const body = await response.json() as { error?: string };
            setError(body.error ?? "No fue posible archivar.");
            setPending(false);
            return;
          }
          router.push(redirectTo);
          router.refresh();
        }}
      >
        <Archive aria-hidden="true" />
        {pending ? "Archivando…" : "Archivar"}
      </Button>
      {error !== null && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
