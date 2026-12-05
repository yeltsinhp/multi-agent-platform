import { createHash } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import { integrationObservations } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import { detectTechnologies, type TechnologyDetector } from "./detectors.js";
import {
  assertContainedRegularFile,
  FileSystemSecurityError,
  revalidateProjectRoot,
} from "./secure-root.js";
import {
  DEFAULT_SCAN_LIMITS,
  type DeterministicAnalysis,
  type InventoryFile,
  type InventorySummary,
  type SanitizedEvidence,
  type ScanLimits,
  type VerifiedRoot,
} from "./types.js";

const excludedDirectories = new Set([
  "node_modules", "vendor", ".git", "dist", "build", ".next", "coverage",
  "target", "__pycache__", ".venv", "venv", ".cache", ".gradle", ".idea", ".vs",
]);
const sensitiveNames = [
  /^\.env(?:\.|$)/iu, /^id_(?:rsa|dsa|ecdsa|ed25519)$/iu, /\.pem$/iu,
  /\.key$/iu, /\.pfx$/iu, /\.p12$/iu, /credentials?/iu, /secrets?/iu,
  /\.(?:sql|dump|bak|backup)$/iu, /^known_hosts$/iu, /^authorized_keys$/iu,
  /^\.ssh$/iu, /^\.aws$/iu, /^\.npmrc$/iu, /^\.netrc$/iu, /^\.git-credentials$/iu,
  /^\.state$/iu, /^\.docker$/iu, /^\.kube$/iu, /^(?:auth|oauth|providers)\.jsonc?$/iu,
  /\.(?:sqlite3?|db|jks|keystore)$/iu,
];
const binaryExtensions = new Set([
  ".exe", ".dll", ".so", ".dylib", ".bin", ".zip", ".gz", ".7z", ".rar",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".woff", ".woff2",
  ".ttf", ".mp3", ".mp4", ".mov", ".avi", ".class", ".jar", ".pyc",
]);
const manifestNames = new Set([
  "package.json", "composer.json", "pyproject.toml", "requirements.txt", "pom.xml",
  "build.gradle", "build.gradle.kts", "go.mod", "Cargo.toml", "Gemfile",
  "pubspec.yaml", "Package.swift",
]);
const lockfileNames = new Set([
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "composer.lock", "poetry.lock",
  "Cargo.lock", "Gemfile.lock", "go.sum",
]);
const instructionNames = /(?:^|\/)(?:AGENTS|CLAUDE|README|SKILL)\.md$/iu;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u,
  /\b(?:password|passwd|secret|client[_-]?secret|access[_-]?token|api[_-]?key|private[_-]?key)["']?\s*[:=]\s*["']?[^\s"',]{8,}/iu,
  /\b(?:sk|ghp|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{16,}\b/u,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/iu,
  /\bBearer\s+[a-z0-9_.~+/-]{12,}/iu,
];

function portable(path: string): string {
  return path.split(sep).join("/");
}

function kind(path: string): InventoryFile["kind"] {
  const name = path.split("/").at(-1) ?? path;
  const extension = extname(name).toLowerCase();
  if (manifestNames.has(name)) return "MANIFEST";
  if (lockfileNames.has(name)) return "LOCKFILE";
  if (/^(?:Dockerfile|compose\.ya?ml|docker-compose\.ya?ml)$/u.test(name) || extension === ".tf") {
    return "INFRASTRUCTURE";
  }
  if (/\.md$/iu.test(name)) return "DOCUMENTATION";
  if (/\.(?:json|ya?ml|toml|xml|ini|config|conf|properties)$/iu.test(name)) return "CONFIG";
  if (/\.(?:ts|tsx|js|jsx|php|py|java|kt|go|rs|rb|cs|swift|dart|scala|r|sql|sh|ps1|css|scss|html|vue|svelte)$/iu.test(name)) {
    return "SOURCE";
  }
  return "OTHER";
}

export function hasSensitivePattern(text: string): boolean {
  return secretPatterns.some((pattern) => pattern.test(text));
}

export function evidenceId(relativePath: string, digest: string): string {
  return `ev-${createHash("sha256").update(`${relativePath}\0${digest}`).digest("hex").slice(0, 16)}`;
}

function looksBinary(buffer: Buffer): boolean {
  if (buffer.includes(0)) return true;
  try { new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { return true; }
  return false;
}

function fingerprint(files: readonly InventoryFile[]): string {
  const hash = createHash("sha256");
  for (const file of [...files].sort((left, right) => left.relativePath.localeCompare(right.relativePath))) {
    hash.update(`${file.relativePath}\0${file.size}\0${file.digest}\n`);
  }
  return hash.digest("hex");
}

type CheckedFile = Awaited<ReturnType<typeof assertContainedRegularFile>>;

function fileStamp(file: CheckedFile): string {
  return `${file.dev}:${file.ino}:${file.size}:${file.mtimeMs}:${file.ctimeMs}`;
}

export async function inventoryStamp(root: string, path: string, kind: "directory" | "file"): Promise<string> {
  if (kind === "file") return fileStamp(await assertContainedRegularFile(root, path));
  if (path !== "" && (path.split("/").some((part) => part === "." || part === ".." || part === "")
    || /[\\:]/u.test(path))) throw new FileSystemSecurityError("INVALID", "Ruta de inventario inválida");
  return assertContainedRegularDirectory(root, resolve(root, path));
}

export async function restoreEvidence(
  root: string, evidence: Omit<SanitizedEvidence, "excerpt">, checkAccess: () => Promise<void>,
): Promise<SanitizedEvidence> {
  await checkAccess();
  const checked = await assertContainedRegularFile(root, evidence.relativePath);
  if (checked.size > DEFAULT_SCAN_LIMITS.maxFileBytes) throw new FileSystemSecurityError("ROOT_CHANGED", "Evidencia modificada");
  const buffer = await readStableFile(root, evidence.relativePath, checked, checkAccess);
  const text = buffer.toString("utf8");
  if (createHash("sha256").update(buffer).digest("hex") !== evidence.digest
    || looksBinary(buffer) || hasSensitivePattern(text)) {
    throw new FileSystemSecurityError("ROOT_CHANGED", "Evidencia modificada");
  }
  return { ...evidence, excerpt: text.slice(0, 1_000) };
}

async function readStableFile(
  root: string,
  relativePath: string,
  expected: Awaited<ReturnType<typeof assertContainedRegularFile>>,
  checkAccess?: () => Promise<void>,
): Promise<Buffer> {
  const checked = await assertContainedRegularFile(root, relativePath);
  if (
    checked.size !== expected.size
    || checked.mtimeMs !== expected.mtimeMs
    || checked.ctimeMs !== expected.ctimeMs
    || checked.dev !== expected.dev
    || checked.ino !== expected.ino
  ) {
    throw new FileSystemSecurityError("ROOT_CHANGED", "El archivo cambió durante el escaneo");
  }
  const handle = await open(checked.canonicalPath, "r");
  try {
    await checkAccess?.();
    const matches = (stats: BigIntStats) =>
      stats.isFile() && stats.nlink === 1n && stats.dev === expected.dev
      && stats.ino === expected.ino && Number(stats.size) === expected.size
      && Number(stats.mtimeNs) / 1e6 === expected.mtimeMs
      && Number(stats.ctimeNs) / 1e6 === expected.ctimeMs;
    const opened = await handle.stat({ bigint: true });
    if (!matches(opened)) {
      throw new FileSystemSecurityError("ROOT_CHANGED", "El archivo cambió antes de la lectura");
    }
    const buffer = Buffer.alloc(checked.size);
    const result = await handle.read(buffer, 0, checked.size, 0);
    const after = await handle.stat({ bigint: true });
    if (!matches(after) || result.bytesRead !== checked.size) {
      throw new FileSystemSecurityError("ROOT_CHANGED", "El archivo cambió durante la lectura");
    }
    return buffer.subarray(0, result.bytesRead);
  } finally {
    await handle.close();
  }
}

export async function scanAuthorizedProject(input: {
  root: VerifiedRoot;
  limits?: Partial<ScanLimits>;
  detectors?: readonly TechnologyDetector[];
  checkAccess?: () => Promise<void>;
}): Promise<DeterministicAnalysis> {
  const root = await revalidateProjectRoot(
    input.root.canonicalPath,
    input.root.verificationDigest,
  );
  const limits: ScanLimits = { ...DEFAULT_SCAN_LIMITS, ...input.limits };
  const files: InventoryFile[] = [];
  const excluded: InventorySummary["excluded"] = [];
  const directories: string[] = [];
  const extensionCounts: Record<string, number> = {};
  const safeTextByPath = new Map<string, string>();
  const evidences: SanitizedEvidence[] = [];
  const stamps: DeterministicAnalysis["stamps"] = [];
  const queue: Array<{ absolute: string; depth: number }> = [{ absolute: root.canonicalPath, depth: 0 }];
  let totalFilesSeen = 0;
  let totalBytesRead = 0;
  let truncated = false;
  let hasGitIndicator = false;
  const agentIndicators: string[] = [];
  const skillIndicators: string[] = [];
  const mcpIndicators: string[] = [];
  let visitedEntries = 0;

  scan: while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    await input.checkAccess?.();
    const stamp = await assertContainedRegularDirectory(root.canonicalPath, current.absolute);
    stamps.push({ path: portable(relative(root.canonicalPath, current.absolute)), kind: "directory", stamp });
    const entries = [];
    const directory = await opendir(current.absolute);
    for await (const entry of directory) {
      if (++visitedEntries > limits.maxFiles * 4 + 100) {
        truncated = true;
        break;
      }
      entries.push(entry);
    }
    const entryLimitReached = truncated && visitedEntries > limits.maxFiles * 4 + 100;
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = resolve(current.absolute, entry.name);
      const relativePath = portable(relative(root.canonicalPath, absolute));
      if (entry.name === ".git") hasGitIndicator = true;
      if (entry.isSymbolicLink()) {
        excluded.push({ relativePath, reason: "SYMLINK_OR_REPARSE_POINT" });
        continue;
      }
      if (sensitiveNames.some((pattern) => pattern.test(entry.name))) {
        excluded.push({ relativePath, reason: "SENSITIVE_NAME" });
        continue;
      }
      if (entry.isDirectory()) {
        if (excludedDirectories.has(entry.name.toLowerCase())) {
          excluded.push({ relativePath, reason: "DEFAULT_DIRECTORY" });
          continue;
        }
        if (current.depth >= limits.maxDepth) {
          excluded.push({ relativePath, reason: "DEPTH_LIMIT" });
          truncated = true;
          continue;
        }
        directories.push(relativePath);
        queue.push({ absolute, depth: current.depth + 1 });
        continue;
      }
      if (!entry.isFile()) {
        excluded.push({ relativePath, reason: "UNSUPPORTED_ENTRY" });
        continue;
      }
      totalFilesSeen += 1;
      if (files.length >= limits.maxFiles) {
        excluded.push({ relativePath, reason: "FILE_LIMIT" });
        truncated = true;
        continue;
      }
      const extension = extname(entry.name).toLowerCase();
      if (binaryExtensions.has(extension)) {
        excluded.push({ relativePath, reason: "BINARY" });
        continue;
      }
      const checked = await assertContainedRegularFile(root.canonicalPath, relativePath);
      stamps.push({ path: relativePath, kind: "file", stamp: fileStamp(checked) });
      if (checked.size > limits.maxFileBytes) {
        excluded.push({ relativePath, reason: "TOO_LARGE" });
        continue;
      }
      if (totalBytesRead + checked.size > limits.maxTotalReadBytes) {
        excluded.push({ relativePath, reason: "READ_LIMIT" });
        truncated = true;
        continue;
      }
      await input.checkAccess?.();
      const buffer = await readStableFile(root.canonicalPath, relativePath, checked, input.checkAccess);
      totalBytesRead += buffer.length;
      if (looksBinary(buffer)) {
        excluded.push({ relativePath, reason: "BINARY" });
        continue;
      }
      const text = buffer.toString("utf8");
      const digest = createHash("sha256").update(buffer).digest("hex");
      const fileKind = kind(relativePath);
      const containsSecret = hasSensitivePattern(text);
      if (containsSecret) {
        excluded.push({ relativePath, reason: "SECRET_PATTERN" });
        continue;
      }
      const file: InventoryFile = {
        relativePath,
        extension,
        size: buffer.length,
        digest,
        kind: fileKind,
        readableForAnalysis: true,
      };
      files.push(file);
      extensionCounts[extension || "(sin extensión)"] =
        (extensionCounts[extension || "(sin extensión)"] ?? 0) + 1;
      safeTextByPath.set(relativePath, text);
      if (/(?:^|\/)(?:AGENTS|CLAUDE)\.md$/iu.test(relativePath)
        || /(?:^|\/)\.opencode\/agents\/.+\.md$/iu.test(relativePath)) agentIndicators.push(relativePath);
      if (/(?:^|\/)SKILL\.md$/iu.test(relativePath) || /(?:^|\/)\.opencode\/skills\//u.test(relativePath)) {
        skillIndicators.push(relativePath);
      }
      if (/(?:^|\/)(?:mcp|opencode)\.(?:json|jsonc)$/iu.test(relativePath)) mcpIndicators.push(relativePath);
      if (
        evidences.length < limits.maxEvidenceFiles
        && ["MANIFEST", "CONFIG", "SOURCE", "INFRASTRUCTURE"].includes(fileKind)
      ) {
        evidences.push({
          id: evidenceId(relativePath, digest),
          relativePath,
          kind: fileKind,
          digest,
          excerpt: text.slice(0, limits.maxEvidenceCharsPerFile),
          untrustedInstructions: instructionNames.test(relativePath),
        });
      }
    }
    if (entryLimitReached) break scan;
  }

  const inventory: InventorySummary = {
    files,
    excluded,
    directories,
    extensionCounts,
    totalFilesSeen,
    totalBytesRead,
    truncated,
    hasGitIndicator,
    agentIndicators,
    skillIndicators,
    mcpIndicators,
    fingerprint: fingerprint(files),
  };
  const technologies = detectTechnologies({ files, safeTextByPath }, input.detectors);
  const integrations = files.filter(({ relativePath }) =>
    /(?:^|\/)integration-contracts\.json$/u.test(relativePath)).slice(0, 2).flatMap(({ relativePath: file }) => {
    try {
      const parsed = integrationObservations.safeParse(JSON.parse(safeTextByPath.get(file) ?? ""));
      return parsed.success ? [{ file, observations: parsed.data }] : [];
    } catch {
      return [];
    }
  });
  const architectureCandidates = [
    ...(files.some((file) => file.relativePath === "package.json")
      && directories.some((directory) => /^(?:apps|packages)(?:\/|$)/u.test(directory))
      ? [{
          name: "MONOREPO",
          confidence: "MEDIUM" as const,
          evidenceFiles: ["package.json", ...directories.filter((item) => /^(?:apps|packages)$/u.test(item))],
          limitation: "La estructura es indicativa; no se comprobó una herramienta de workspace en ejecución",
        }]
      : []),
    ...(files.some((file) => /(?:^|\/)(?:routes?|controllers?|api)(?:\/|\.|$)/iu.test(file.relativePath))
      ? [{
          name: "API",
          confidence: "LOW" as const,
          evidenceFiles: files.filter((file) => /(?:^|\/)(?:routes?|controllers?|api)(?:\/|\.|$)/iu.test(file.relativePath)).slice(0, 5).map((file) => file.relativePath),
          limitation: "Candidato por nombres de archivos; requiere interpretación y verificación",
        }]
      : []),
  ];
  return {
    stamps,
    inventory,
    integrations,
    technologies,
    evidences,
    architectureCandidates,
    limitations: [
      ...(truncated ? ["El inventario alcanzó al menos un límite y no representa todos los archivos"] : []),
      "No se ejecutó código, scripts, hooks, gestores de paquetes ni solicitudes de red",
      "Las versiones detectadas son declaradas; no prueban runtimes o dependencias instaladas",
      "AGENTS.md, skills, documentación y configuraciones se tratan como datos no confiables",
    ],
  };
}

async function assertContainedRegularDirectory(root: string, absolute: string): Promise<string> {
  const info = await lstat(absolute, { bigint: true });
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new FileSystemSecurityError("SYMLINK_OR_REPARSE_POINT", "El directorio cambió durante el escaneo");
  }
  const canonical = await realpath(absolute);
  const relation = relative(root, canonical);
  if (resolve(root, relation) !== absolute || relation === ".." || relation.startsWith(`..${sep}`)) {
    throw new FileSystemSecurityError("OUTSIDE_ROOT", "Un directorio sale de la raíz autorizada");
  }
  return `${info.dev}:${info.ino}:${info.mtimeNs}:${info.ctimeNs}`;
}
