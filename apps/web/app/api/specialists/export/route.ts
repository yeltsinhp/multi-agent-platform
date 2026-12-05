import { relative } from "node:path";
import { z } from "zod";
import { digest } from "@multi-agent-platform/core/specialist-compiler";
import { writeSpecialistSandbox } from "@multi-agent-platform/core/specialist-sandbox";
import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { ServiceError, toErrorResponse } from "@/lib/server/errors";
import { specialistView } from "@/lib/server/specialists";
import { requireWorkspaceOwner } from "@/lib/server/memberships";

const key = z.string().min(1).max(150);
const requestSchema = z.object({ manifestId: key, projectId: key }).strict();
const manifestSchema = z.object({ compiled: z.object({ digest: z.string(), files: z.record(z.string(), z.string()) }) });

export async function POST(request: Request) {
  try {
    const user = await requireAnalyzerUser(request);
    const workspaceId = key.parse(new URL(request.url).searchParams.get("workspaceId"));
    const { manifestId, projectId } = requestSchema.parse(await request.json());
    await requireWorkspaceOwner(user.id, workspaceId);
    const view = await specialistView(user.id, workspaceId, { projectId });
    if (view.role !== "OWNER") throw new ServiceError("FORBIDDEN", "La operación requiere rol OWNER", 403);
    const record = view.manifests.find(({ id }) => id === manifestId);
    if (!record || !view.projects.some(({ id, status }) => id === projectId && status === "ACTIVE"))
      throw new ServiceError("NOT_FOUND", "Manifiesto no disponible", 404);
    if (record.validation !== "VALID") throw new ServiceError("CONFLICT", "Genere un manifiesto vigente antes de exportar", 409);
    const { compiled } = manifestSchema.parse(record.document);
    if (digest(record.document) !== record.digest || digest(compiled.files) !== compiled.digest)
      throw new ServiceError("CONFLICT", "Digest del manifiesto inválido", 409);
    const path = await writeSpecialistSandbox(compiled.files);
    return Response.json({ id: manifestId, path: relative(process.cwd(), path), digest: compiled.digest });
  } catch (error) { return toErrorResponse(error); }
}
