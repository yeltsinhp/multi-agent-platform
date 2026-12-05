import { z } from "zod";
import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { toErrorResponse } from "@/lib/server/errors";
import { changeConnectionProfile, readProviderManager } from "@/lib/server/provider-manager";
import { providerRecoveryCommand, recoverCollaboration } from "@/lib/server/provider-recovery";

const workspace = (request: Request) => z.string().min(1).max(150).parse(new URL(request.url).searchParams.get("workspaceId"));
export async function GET(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const days = z.coerce.number().int().min(1).max(90).parse(new URL(request.url).searchParams.get("days") ?? 30);
    return Response.json(await readProviderManager(user.id, workspace(request), undefined, days), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const input: unknown = await request.json();
    if (input && typeof input === "object" && "action" in input && input.action === "recoverWork") {
      const { executionId } = providerRecoveryCommand.parse(input);
      return Response.json(await recoverCollaboration(user.id, workspace(request), executionId));
    }
    return Response.json(await changeConnectionProfile(user.id, workspace(request), input));
  } catch (error) { return toErrorResponse(error); }
}
