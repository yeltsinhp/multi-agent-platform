import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileBlackboard } from "../../packages/core/src/blackboard.js";

describe("recuperación local", () => {
  it("recupera contexto persistido", async () => {
    const store = new FileBlackboard(await mkdtemp(join(tmpdir(), "map-recovery-")));
    const board = {
      objective: "recuperar", acceptanceCriteria: ["persistencia"], findings: ["guardado"],
      agentResults: { analyst: "ok" }, verification: "APPROVED" as const,
      rounds: 1, events: [{ at: new Date().toISOString(), type: "saved", actor: "system" }],
    };
    await store.save(board);
    expect(await store.load()).toEqual(board);
  });
});
