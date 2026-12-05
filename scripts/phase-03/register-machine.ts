import { getPrisma } from "../../packages/database/src/index.ts";
import { ensureLocalMachineIdentity } from "../../packages/project-analyzer/src/index.ts";

const nameIndex = process.argv.indexOf("--name");
const name = nameIndex >= 0 ? process.argv[nameIndex + 1] : undefined;
const identity = await ensureLocalMachineIdentity(name === undefined ? {} : { name });
const database = getPrisma();
try {
  const machine = await database.localMachine.upsert({
    where: { id: identity.id },
    create: {
      id: identity.id,
      name: identity.name,
      platform: identity.platform,
    },
    update: {
      name: identity.name,
      platform: identity.platform,
      status: "ACTIVE",
      lastSeenAt: new Date(),
    },
  });
  console.log(`Máquina local registrada: ${machine.id} (${machine.platform})`);
} finally {
  await database.$disconnect();
}
