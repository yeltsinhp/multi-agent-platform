import { KeyRound, UserRound } from "lucide-react";
import { OpenCodeDiagnostic } from "@/components/opencode-diagnostic";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getRequiredSession } from "@/lib/session";

export const metadata = { title: "Ajustes" };

export default async function SettingsPage() {
  const session = await getRequiredSession();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Ajustes</h1>
        <p className="mt-2 text-muted-foreground">
          Cuenta local y conectividad de la plataforma.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <UserRound className="size-5 text-primary" aria-hidden="true" />
            <CardTitle className="pt-2">Cuenta</CardTitle>
            <CardDescription>Identidad autenticada en esta instalación.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p><span className="text-muted-foreground">Nombre:</span> {session.user.name}</p>
            <p><span className="text-muted-foreground">Correo:</span> {session.user.email}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <KeyRound className="size-5 text-primary" aria-hidden="true" />
            <CardTitle className="pt-2">OpenCode local</CardTitle>
            <CardDescription>
              Descubrimiento oficial restringido a HTTP sobre loopback.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OpenCodeDiagnostic />
            <p className="mt-3 text-sm text-muted-foreground">
              El operador local selecciona el modelo del Analyzer mediante OPENCODE_MODEL.
              El Worker vuelve a validarlo en el catálogo de su ubicación al iniciar un análisis.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
