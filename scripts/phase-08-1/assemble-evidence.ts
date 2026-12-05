import { readFile, writeFile } from "node:fs/promises";

const prefix = "artifacts/phase-08-1";
const read = async (name: string) => JSON.parse(await readFile(`${prefix}-simulated/${name}.json`, "utf8"));
const write = (name: string, data: unknown) => writeFile(`${prefix}-${name}.json`, `${JSON.stringify(data, null, 2)}\n`);
const families = await Promise.all(["PROJECT", "ECOSYSTEM", "IMPACT", "COLLABORATION", "ORCHESTRATION"].map(read));
await write("universal-recovery-matrix", { source: "SIMULATED_ENGINE_POSTGRESQL", rows: families.map(({ data }) => data) });
await write("blackboard-recovery", { ...families[3], legacy: (await read("legacy")).data });
await write("orchestrator-recovery", families[4]);
await write("model-impact", await read("model-impact"));
const observed = await read("usage");
await write("family-usage-metrics", {
  ...observed,
  fixtureMatrix: families.map(({ data }) => ({ family: data.family, ...data.usage })),
});
