export interface EngineSession {
  id: string;
  directory: string;
}

export interface PromptResult {
  sessionId: string;
  text: string;
}

export interface ExecutionEngine {
  health(): Promise<{ version: string; ready: boolean }>;
  createSession(directory: string, title: string, agent?: string): Promise<EngineSession>;
  prompt(sessionId: string, text: string, signal?: AbortSignal): Promise<PromptResult>;
  interrupt(sessionId: string): Promise<void>;
  close(): Promise<void>;
}
