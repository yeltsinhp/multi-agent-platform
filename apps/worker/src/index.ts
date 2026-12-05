import { randomUUID } from "node:crypto";
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { getPrisma } from "@multi-agent-platform/database";
import { OpenCodeAdapter } from "@multi-agent-platform/opencode-adapter";
import { loadLocalMachineIdentity } from "@multi-agent-platform/project-analyzer";
import { runClaimedAnalysis } from "./analysis-runner.js";
import { runEcosystemAnalysis } from "./ecosystem-runner.js";
import { runCollaboration } from "./collaboration-runner.js";
import { claimNextWorkerAnalysis, renewLease } from "./queue.js";

loadEnv({ path: resolve(import.meta.dirname, "../../../.env"), override: false, quiet: true });
const workerId = `analysis-worker-${randomUUID()}`;
const once = process.argv.includes("--once");
const machine = await loadLocalMachineIdentity(
  process.env.MAP_LOCAL_STATE_DIR ?? resolve(import.meta.dirname, "../../../.local"),
);
if (machine === null || machine.platform !== process.platform) {
  throw new Error("Registra primero la máquina local con npm run machine:register");
}
const database = getPrisma();
let stopping = false;
process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

try {
  do {
    const claim = await claimNextWorkerAnalysis(workerId, database, machine.id);
    if (claim === null) {
      if (once) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
      continue;
    }
    let engine: OpenCodeAdapter | undefined;
    const collaboration = "kind" in claim && claim.kind === "COLLABORATION";
    const analysis = collaboration ? null : "kind" in claim
      ? await database.ecosystemAnalysis.findUnique({ where: { id: claim.id }, select: { mode: true } })
      : await database.projectAnalysis.findUnique({ where: { id: claim.id }, select: { mode: true } });
    if (collaboration ? process.env.MAP_COLLABORATION_FIXTURE_AI === "1"
      : analysis?.mode === "INTELLIGENT" && process.env.MAP_ANALYZER_FIXTURE_AI === "1") {
      engine = await OpenCodeAdapter.connect({
        allowedRoots: [resolve(import.meta.dirname, "../../../sandbox")],
      }).catch(() => undefined);
    }
    const leaseTimer = setInterval(() => {
      void renewLease(claim, workerId, database).catch(() => undefined);
    }, 10_000);
    try {
      const input = { claim, workerId, database, machineId: machine.id, ...(engine === undefined ? {} : { engine }) };
      if (collaboration) await runCollaboration(input);
      else if ("kind" in claim) await runEcosystemAnalysis(input);
      else await runClaimedAnalysis(input);
    } finally {
      clearInterval(leaseTimer);
      await engine?.close();
    }
  } while (!once && !stopping);
} finally {
  await database.$disconnect();
}
