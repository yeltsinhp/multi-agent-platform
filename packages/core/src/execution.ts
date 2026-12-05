import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const executionStates = [
  "PENDING", "RUNNING", "COMPLETED", "FAILED", "CANCELLED", "BLOCKED",
] as const;

export type ExecutionState = (typeof executionStates)[number];

export interface ExecutionRecord {
  id: string;
  state: ExecutionState;
  updatedAt: string;
  attempt: number;
  error?: string;
}

const transitions: Record<ExecutionState, readonly ExecutionState[]> = {
  PENDING: ["RUNNING", "CANCELLED", "BLOCKED"],
  RUNNING: ["COMPLETED", "FAILED", "CANCELLED", "BLOCKED"],
  COMPLETED: [],
  FAILED: ["PENDING", "BLOCKED"],
  CANCELLED: ["PENDING"],
  BLOCKED: ["PENDING"],
};

export function transition(record: ExecutionRecord, next: ExecutionState): ExecutionRecord {
  if (!transitions[record.state].includes(next)) {
    throw new Error(`Transición inválida: ${record.state} -> ${next}`);
  }
  return { ...record, state: next, updatedAt: new Date().toISOString() };
}

export function pending(records: readonly ExecutionRecord[]): ExecutionRecord[] {
  return records.filter((record) => record.state === "PENDING");
}

export type EngineErrorKind = "AUTHENTICATION" | "RATE_LIMIT" | "TIMEOUT" | "UNKNOWN";

export function classifyEngineError(error: unknown): EngineErrorKind {
  const text = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (/401|unauthori[sz]ed|authentication/.test(text)) return "AUTHENTICATION";
  if (/429|rate.?limit|quota/.test(text)) return "RATE_LIMIT";
  if (/timeout|aborted/.test(text)) return "TIMEOUT";
  return "UNKNOWN";
}

export interface EngineFailureDecision {
  execution: ExecutionRecord;
  kind: EngineErrorKind;
  pauseNewAssignments: boolean;
}

export function handleEngineFailure(
  execution: ExecutionRecord,
  error: unknown,
): EngineFailureDecision {
  const kind = classifyEngineError(error);
  const pauseNewAssignments = kind === "AUTHENTICATION" || kind === "RATE_LIMIT";
  return {
    execution: {
      ...transition(execution, pauseNewAssignments ? "BLOCKED" : "FAILED"),
      error: error instanceof Error ? error.message : String(error),
    },
    kind,
    pauseNewAssignments,
  };
}

export interface PersistedExecution extends ExecutionRecord {
  objective: string;
  checkpoint: string;
  completedWork: string[];
  pendingWork: string[];
  originalSessionId?: string;
  recoveredSessionId?: string;
}

export class FileExecutionStore {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async save(execution: PersistedExecution): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true });
    const temporaryPath = `${this.#path}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(execution, null, 2)}\n`, "utf8");
    await rename(temporaryPath, this.#path);
  }

  async load(): Promise<PersistedExecution> {
    const value: unknown = JSON.parse(await readFile(this.#path, "utf8"));
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("Estado de ejecución persistido inválido");
    }
    const candidate = value as Partial<PersistedExecution>;
    if (
      typeof candidate.id !== "string"
      || !executionStates.includes(candidate.state as ExecutionState)
      || typeof candidate.objective !== "string"
      || typeof candidate.checkpoint !== "string"
      || !Array.isArray(candidate.completedWork)
      || !Array.isArray(candidate.pendingWork)
    ) {
      throw new Error("Estado de ejecución persistido incompleto");
    }
    return candidate as PersistedExecution;
  }
}
