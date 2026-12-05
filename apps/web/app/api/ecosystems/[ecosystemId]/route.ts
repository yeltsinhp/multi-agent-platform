import { requireAnalyzerUser } from "@/lib/server/api-auth";
import { getEcosystem, mutateEcosystem } from "@/lib/server/ecosystems";
import { toErrorResponse } from "@/lib/server/errors";

type Context = { params: Promise<{ ecosystemId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = await requireAnalyzerUser(request);
    return Response.json(await getEcosystem(user.id, (await params).ecosystemId));
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const user = await requireAnalyzerUser(request);
    return Response.json(await mutateEcosystem(user.id, (await params).ecosystemId, await request.json()));
  } catch (error) { return toErrorResponse(error); }
}
