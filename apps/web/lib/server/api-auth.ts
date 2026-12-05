import { getAuth } from "@/lib/auth";
import { getServerEnv } from "@/lib/env";
import { ServiceError } from "./errors.ts";

export async function requireApiUser(request: Request) {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (session === null) {
    throw new ServiceError("FORBIDDEN", "No autorizado", 401);
  }
  return session.user;
}

export async function requireAnalyzerUser(request: Request) {
  const user = await requireApiUser(request);
  if (request.method !== "GET"
    && request.headers.get("Origin") !== new URL(getServerEnv().BETTER_AUTH_URL).origin) {
    throw new ServiceError("FORBIDDEN", "Origen de solicitud no permitido", 403);
  }
  return user;
}
