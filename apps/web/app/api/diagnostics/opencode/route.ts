import { diagnoseOpenCode } from "@multi-agent-platform/opencode-adapter/diagnostic";
import { getAuth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let observed: { expires: number; value: ReturnType<typeof diagnoseOpenCode> } | undefined;

export async function GET(request: Request): Promise<Response> {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (session === null) {
    return Response.json(
      { error: "No autorizado" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!observed || observed.expires <= Date.now())
    observed = { expires: Date.now() + 15_000, value: diagnoseOpenCode({ timeoutMs: 2_000 }) };
  const diagnostic = await observed.value;
  return Response.json(diagnostic, {
    headers: { "Cache-Control": "no-store" },
  });
}
