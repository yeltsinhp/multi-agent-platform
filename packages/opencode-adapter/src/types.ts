export interface EngineSession {
  id: string;
  directory: string;
}

export interface PromptResult {
  sessionId: string;
  text: string;
  model?: ModelRef;
  observedRetries?: number;
}

export interface CancellationResult {
  sessionId: string;
  interrupted: boolean;
}

export interface ExecutionEngine {
  health(): Promise<{ version: string; ready: boolean }>;
  createSession(directory: string, title: string, agent?: string, model?: ModelRef): Promise<EngineSession>;
  resolveModel?(directory: string, explicit?: string): Promise<ModelSelection>;
  prompt(sessionId: string, text: string, signal?: AbortSignal): Promise<PromptResult>;
  interrupt(sessionId: string): Promise<CancellationResult>;
  isActive?(sessionId: string, signal?: AbortSignal): Promise<boolean>;
  observedRetries?(sessionId: string): Promise<number | null>;
  close(): Promise<void>;
}
import type { ModelRef, ModelSelection } from "./model-resolver.js";
