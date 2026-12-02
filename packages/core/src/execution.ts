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
