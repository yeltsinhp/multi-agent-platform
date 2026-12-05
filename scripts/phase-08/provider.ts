import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { config } from "dotenv";
import { z } from "zod";
import { getPrisma } from "@multi-agent-platform/database";
import { observeOpenCode } from "@multi-agent-platform/opencode-adapter/diagnostic";
import { loadLocalMachineIdentity } from "@multi-agent-platform/project-analyzer";
import { lockProvider } from "../../packages/database/src/provider-management.ts";

config({ quiet: true });
const command = process.argv[2];
const output = process.argv.includes("--evidence");
if (!["diagnose", "pause", "resume"].includes(command ?? "")) throw new Error("Use diagnose, pause o resume.");
if (command === "resume" && !process.argv.includes("--confirm")) throw new Error("La reanudación requiere --confirm.");

const machine = output ? null : await loadLocalMachineIdentity();
if (!machine && (!output || command !== "diagnose")) throw new Error("Máquina local no registrada.");
const database = machine ? getPrisma() : null;
try {
  const observation = command === "pause" ? null : await observeOpenCode(
    resolve(import.meta.dirname, "../../sandbox/analyzer-runtime"), process.env.OPENCODE_MODEL);
  if (output && observation) {
    await mkdir("artifacts", { recursive: true });
    await writeFile("artifacts/phase-08-provider-diagnostics.json", `${JSON.stringify({
      ...observation, source: "LOCAL_OPENCODE_WITHOUT_INFERENCE", ownPrompts: 0,
    }, null, 2)}\n`);
  }
  if (database && machine) await database.$transaction(async (tx) => {
    const local = await lockProvider(tx, machine.id);
    if (local.platform !== process.platform || local.status !== "ACTIVE") throw new Error("Máquina local inactiva.");
    const current = await tx.providerObservation.findUnique({ where: { machineId: machine.id } });
    const observedAt = observation ? new Date(observation.checkedAt) : null;
    if (observation && observedAt && (!current || observedAt > current.checkedAt)) {
      const data = { checkedAt: observedAt, snapshot: z.record(z.string(), z.json()).parse(observation) };
      await tx.providerObservation.upsert({ where: { machineId: machine.id }, create: { machineId: machine.id, ...data }, update: data });
      await tx.providerEvent.create({ data: { machineId: machine.id, kind: "DIAGNOSTIC", source: "LOCAL_OPERATOR", code: observation.service } });
    }
    if (command === "pause" && !local.providerPauseCode) {
      await tx.localMachine.update({ where: { id: machine.id }, data: { providerPauseCode: "OPERATOR_PAUSE", providerPausedAt: new Date() } });
      await tx.providerEvent.create({ data: { machineId: machine.id, kind: "PAUSED", source: "LOCAL_OPERATOR", code: "OPERATOR_PAUSE" } });
    }
  });
  if (database && machine && command === "resume") {
    const { authorizeProviderRecovery } = await import("../../packages/database/src/provider-management.ts");
    try {
      await authorizeProviderRecovery(database, machine.id);
    } catch (error) {
      const code = error instanceof Error && ["MACHINE_NOT_ACTIVE", "RETRY_AFTER_PENDING", "DIAGNOSTIC_REQUIRED",
        "SESSION_RECONCILIATION_REQUIRED"].includes(error.message) ? error.message : "RECOVERY_ERROR";
      await database.providerEvent.create({ data: { machineId: machine.id, kind: "RECOVERY_BLOCKED", source: "LOCAL_OPERATOR", code } });
      throw new Error(code);
    }
  }
  console.log(JSON.stringify(observation ? { service: observation.service, version: observation.version,
    authentication: observation.authentication, catalog: observation.catalog, models: observation.models.length,
    providers: observation.providers.length, requested: observation.requested, selection: observation.selection } : { command }));
} finally {
  await database?.$disconnect();
}
