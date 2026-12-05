export const DEFAULT_SCAN_LIMITS = {
  maxDepth: 12,
  maxFiles: 2_000,
  maxFileBytes: 512 * 1024,
  maxTotalReadBytes: 5 * 1024 * 1024,
  maxEvidenceFiles: 40,
  maxEvidenceCharsPerFile: 4_000,
} as const;

export interface ScanLimits {
  maxDepth: number;
  maxFiles: number;
  maxFileBytes: number;
  maxTotalReadBytes: number;
  maxEvidenceFiles: number;
  maxEvidenceCharsPerFile: number;
}

export type InventoryExclusionReason =
  | "DEFAULT_DIRECTORY"
  | "SENSITIVE_NAME"
  | "BINARY"
  | "TOO_LARGE"
  | "SYMLINK_OR_REPARSE_POINT"
  | "DEPTH_LIMIT"
  | "FILE_LIMIT"
  | "READ_LIMIT"
  | "SECRET_PATTERN"
  | "UNSUPPORTED_ENTRY";

export interface InventoryFile {
  relativePath: string;
  extension: string;
  size: number;
  digest: string;
  kind: "MANIFEST" | "LOCKFILE" | "CONFIG" | "DOCUMENTATION" | "SOURCE" | "INFRASTRUCTURE" | "OTHER";
  readableForAnalysis: boolean;
  exclusionReason?: InventoryExclusionReason;
}

export interface InventorySummary {
  files: InventoryFile[];
  excluded: Array<{ relativePath: string; reason: InventoryExclusionReason }>;
  directories: string[];
  extensionCounts: Record<string, number>;
  totalFilesSeen: number;
  totalBytesRead: number;
  truncated: boolean;
  hasGitIndicator: boolean;
  agentIndicators: string[];
  skillIndicators: string[];
  mcpIndicators: string[];
  fingerprint: string;
}

export interface SanitizedEvidence {
  id: string;
  relativePath: string;
  kind: InventoryFile["kind"];
  digest: string;
  excerpt: string;
  untrustedInstructions: boolean;
}

export interface TechnologyEvidence {
  name: string;
  category: "LANGUAGE" | "FRAMEWORK" | "RUNTIME" | "DEPENDENCY" | "DATABASE" | "INFRASTRUCTURE" | "TESTING" | "TOOL";
  version: string | null;
  versionSource: "DECLARED" | "RESOLVED" | "UNKNOWN";
  evidenceFile: string;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  observations: string;
}

export interface DeterministicAnalysis {
  integrations: Array<{
    file: string;
    observations: import("@multi-agent-platform/ecosystem-analyzer/contracts").Snapshot["reports"][number]["integrations"][number]["observation"][];
  }>;
  stamps: Array<{ path: string; kind: "directory" | "file"; stamp: string }>;
  inventory: InventorySummary;
  technologies: TechnologyEvidence[];
  evidences: SanitizedEvidence[];
  architectureCandidates: Array<{
    name: string;
    confidence: "MEDIUM" | "LOW";
    evidenceFiles: string[];
    limitation: string;
  }>;
  limitations: string[];
}

export interface VerifiedRoot {
  canonicalPath: string;
  platform: NodeJS.Platform;
  verificationDigest: string;
}
