import { createHash } from "node:crypto";

export function createAuthorizationDigest(input: {
  grantId: string;
  machineId: string;
  canonicalPath: string;
  verificationDigest: string;
  scopes: readonly string[];
  authorizedAt: Date;
}): string {
  return createHash("sha256").update([
    input.grantId,
    input.machineId,
    input.canonicalPath.toLocaleLowerCase("en-US"),
    input.verificationDigest,
    input.scopes.join(","),
    input.authorizedAt.toISOString(),
  ].join("\0")).digest("hex");
}
