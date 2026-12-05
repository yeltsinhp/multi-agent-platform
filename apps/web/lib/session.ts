import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";

export async function getRequiredSession() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (session === null) redirect("/login");
  return session;
}

export async function getOptionalSession() {
  try {
    return await getAuth().api.getSession({ headers: await headers() });
  } catch {
    return null;
  }
}
