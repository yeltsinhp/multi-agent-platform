import { mkdir, writeFile } from "node:fs/promises";
import { getPrisma } from "@multi-agent-platform/database";
import { authorizeProviderRecovery } from "../../packages/database/src/provider-management.ts";
import { readFamilyUsage, workFamilies } from "../../apps/web/lib/server/provider-usage.ts";

export async function simulatedFamilyUsage(db: ReturnType<typeof getPrisma>, workspaceId: string, family: typeof workFamilies[number]) {
  const usage = await db.$transaction((tx) => readFamilyUsage(tx, workspaceId, 30), { isolationLevel: "RepeatableRead" });
  return usage.families.find((row) => row.family === family)!;
}

export function recoveryObservation(model: string) {
  const selected = { providerID: "openai", id: model };
  return { engine: "opencode", service: "AVAILABLE", version: null, authentication: "UNKNOWN", catalog: "OBSERVED", complete: true,
    selection: "AVAILABLE", requested: `openai/${model}`, resolved: selected, defaultModel: selected,
    providers: [{ id: "openai", activation: "enabled" }], models: [{ ...selected, enabled: true, deprecated: false }] };
}

export async function simulatedRecovery(db: ReturnType<typeof getPrisma>, machineId: string, model: string) {
  const data = { checkedAt: new Date(), snapshot: recoveryObservation(model) };
  await db.providerObservation.upsert({ where: { machineId }, create: { machineId, ...data }, update: data });
  return authorizeProviderRecovery(db, machineId);
}

export async function recoveryEvidence(name: string, data: unknown) {
  if (process.env.MAP_EXPORT_RECOVERY_EVIDENCE !== "1") return;
  await mkdir("artifacts/phase-08-1-simulated", { recursive: true });
  await writeFile(`artifacts/phase-08-1-simulated/${name}.json`,
    `${JSON.stringify({ source: "SIMULATED_ENGINE_POSTGRESQL", data }, null, 2)}\n`);
}
