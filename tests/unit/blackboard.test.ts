import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileBlackboard } from "../../packages/core/src/blackboard.js";

describe("Blackboard", () => {
  it("persiste tablero y separa resultados por agente", async () => {
    const root = await mkdtemp(join(tmpdir(), "map-board-"));
    const store = new FileBlackboard(root);
    await store.save({
      objective: "validar", acceptanceCriteria: ["id"], findings: [],
      agentResults: {}, verification: "PENDING", rounds: 1, events: [],
    });
    await Promise.all([
      store.publishAgentResult("analyst", "hallazgo"),
      store.publishAgentResult("verifier", "APROBADO"),
    ]);
    expect((await store.load()).objective).toBe("validar");
    expect(await readFile(join(root, "agents", "analyst.md"), "utf8")).toContain("hallazgo");
  });
});
