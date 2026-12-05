import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileBlackboard } from "../../packages/core/src/blackboard.js";
import { FileExecutionStore, type PersistedExecution } from "../../packages/core/src/execution.js";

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

  it("recupera trabajo completado y pendiente desde un checkpoint", async () => {
    const root = await mkdtemp(join(tmpdir(), "map-execution-"));
    const path = join(root, "state.json");
    let store: FileExecutionStore | undefined = new FileExecutionStore(path);
    const execution: PersistedExecution = {
      id: "recovery-test",
      state: "CANCELLED",
      updatedAt: new Date().toISOString(),
      attempt: 1,
      objective: "identificar proyecto",
      checkpoint: "sesión inicial interrumpida",
      completedWork: ["objetivo persistido"],
      pendingWork: ["identificar PROJECT_ID.txt"],
      originalSessionId: "ses_original",
    };
    await store.save(execution);

    store = undefined;
    const recovered = await new FileExecutionStore(path).load();

    expect(recovered.completedWork).toEqual(["objetivo persistido"]);
    expect(recovered.pendingWork).toEqual(["identificar PROJECT_ID.txt"]);
    expect(recovered.originalSessionId).toBe("ses_original");
  });
});
