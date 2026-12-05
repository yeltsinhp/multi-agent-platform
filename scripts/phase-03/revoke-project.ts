import { getPrisma } from "../../packages/database/src/index.ts";
import { ensureLocalMachineIdentity } from "../../packages/project-analyzer/src/index.ts";

const index = process.argv.indexOf("--project");
const projectId = index >= 0 ? process.argv[index + 1] : undefined;
if (projectId === undefined || projectId === "") throw new Error("Falta --project");
const identity = await ensureLocalMachineIdentity();
const database = getPrisma();
try {
  const now = new Date();
  const result = await database.projectAccessGrant.updateMany({
    where: {
      projectId,
      status: { in: ["ACTIVE", "REQUESTED"] },
      location: { machineId: identity.id },
    },
    data: { status: "REVOKED", revokedAt: now },
  });
  console.log(`Autorizaciones revocadas: ${result.count}`);
} finally {
  await database.$disconnect();
}
