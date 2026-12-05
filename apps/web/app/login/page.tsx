import { Bot, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getOptionalSession } from "@/lib/session";

export const metadata = { title: "Ingreso" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getOptionalSession() !== null) redirect("/dashboard");

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden p-6">
      <div className="absolute right-5 top-5"><ThemeToggle /></div>
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.13),transparent_38%)]" />
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-4">
          <div className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Bot aria-hidden="true" />
          </div>
          <div>
            <CardTitle className="text-2xl">Multi-Agent Platform</CardTitle>
            <CardDescription className="mt-2">
              Acceso privado a la fundación local de coordinación.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <LoginForm />
          <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-4" aria-hidden="true" />
            El registro público está deshabilitado.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
