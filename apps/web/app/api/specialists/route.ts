import { resolve } from "node:path";
import { z } from "zod";
import { OpenCodeAdapter } from "@multi-agent-platform/opencode-adapter";
import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { ServiceError, toErrorResponse } from "@/lib/server/errors";
import { changeSpecialists, specialistView } from "@/lib/server/specialists";

const key = z.string().min(1).max(150);

export async function GET(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const params = new URL(request.url).searchParams;
    const workspaceId = key.parse(params.get("workspaceId"));
    const projectId = params.get("projectId");
    const analysisId = params.get("analysisId");
    return Response.json(await specialistView(user.id, workspaceId, {
      ...(projectId ? { projectId: key.parse(projectId) } : {}),
      ...(analysisId ? { analysisId: key.parse(analysisId) } : {}),
    }));
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const workspaceId = key.parse(new URL(request.url).searchParams.get("workspaceId"));
    return Response.json(await changeSpecialists(user.id, workspaceId, await request.json(), undefined, async (model) => {
      const sandbox = resolve(process.cwd(), "../../sandbox");
      try {
        const engine = await OpenCodeAdapter.connect({ allowedRoots: [sandbox] });
        try { return await engine.resolveModel(resolve(sandbox, "analyzer-runtime"), model); }
        finally { await engine.close(); }
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error
          && typeof error.code === "string" && /^MODEL_[A-Z_]+$/u.test(error.code) ? error.code : "MODEL_CATALOG_UNAVAILABLE";
        throw new ServiceError("CONFLICT", code, 409);
      }
    }));
  } catch (error) { return toErrorResponse(error); }
}
