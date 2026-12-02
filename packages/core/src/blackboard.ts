import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface Blackboard {
  objective: string;
  acceptanceCriteria: string[];
  findings: string[];
  agentResults: Record<string, string>;
  verification: "PENDING" | "APPROVED" | "REJECTED" | "BLOCKED";
  rounds: number;
  events: Array<{ at: string; type: string; actor: string }>;
}

export class FileBlackboard {
  readonly #root: string;
  constructor(root: string) { this.#root = root; }

  async save(board: Blackboard): Promise<void> {
    await mkdir(this.#root, { recursive: true });
    await writeFile(join(this.#root, "board.json"), `${JSON.stringify(board, null, 2)}\n`, "utf8");
  }

  async load(): Promise<Blackboard> {
    return JSON.parse(await readFile(join(this.#root, "board.json"), "utf8")) as Blackboard;
  }

  async publishAgentResult(agent: string, result: string): Promise<void> {
    await mkdir(join(this.#root, "agents"), { recursive: true });
    await writeFile(join(this.#root, "agents", `${agent}.md`), `${result}\n`, "utf8");
  }
}
