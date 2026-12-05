import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, realpath } from "node:fs/promises";
import { homedir, platform } from "node:os";
import { dirname, isAbsolute, parse, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { VerifiedRoot } from "./types.js";
import { validateLocalPathSyntax } from "../../core/src/project-registration.js";

export class FileSystemSecurityError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "ACCESS_DENIED"
      | "INVALID"
      | "UNSUPPORTED"
      | "OUTSIDE_ROOT"
      | "SYMLINK_OR_REPARSE_POINT"
      | "ROOT_CHANGED",
    message: string,
  ) {
    super(message);
    this.name = "FileSystemSecurityError";
  }
}

function normalized(path: string): string {
  return resolve(path).replaceAll("/", "\\").toLocaleLowerCase("en-US");
}

function contains(root: string, target: string): boolean {
  const result = relative(root, target);
  return result === "" || (!result.startsWith("..") && !isAbsolute(result));
}

export const analyzerFixtureDirectory = fileURLToPath(
  new URL("../../../sandbox/analyzer-fixtures", import.meta.url),
);

export function assertAnalyzerFixturePath(candidate: string): void {
  validateWindowsRootSyntax(candidate);
  const fixtureName = relative(analyzerFixtureDirectory, candidate);
  if (!isAbsolute(candidate) || !/^[a-z0-9][a-z0-9-]{0,79}$/iu.test(fixtureName)
    || normalized(candidate) !== normalized(resolve(analyzerFixtureDirectory, fixtureName))) {
    throw new FileSystemSecurityError("ACCESS_DENIED", "El análisis solo admite fixtures controlados de sandbox");
  }
}

function validateWindowsRootSyntax(path: string): void {
  try {
    validateLocalPathSyntax(path);
  } catch {
    throw new FileSystemSecurityError("INVALID", "Ruta Windows no admitida");
  }
}

function protectedRoots(): string[] {
  const candidates = [
    parse(process.cwd()).root,
    homedir(),
    process.env.SystemRoot,
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    process.env.ProgramData,
  ];
  return candidates
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .map(normalized);
}

function assertNotBroadOrProtected(canonicalPath: string): void {
  const candidate = normalized(canonicalPath);
  const systemPaths = protectedRoots().slice(2);
  for (const protectedRoot of protectedRoots()) {
    if (contains(candidate, protectedRoot)
      || (systemPaths.includes(protectedRoot) && contains(protectedRoot, candidate))) {
      throw new FileSystemSecurityError(
        "ACCESS_DENIED",
        "La ubicación coincide con una raíz amplia o protegida",
      );
    }
  }
}

function translate(error: unknown): FileSystemSecurityError {
  if (error instanceof FileSystemSecurityError) return error;
  const code = typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : "";
  if (code === "ENOENT") return new FileSystemSecurityError("NOT_FOUND", "La ubicación no existe");
  if (code === "EACCES" || code === "EPERM") {
    return new FileSystemSecurityError("ACCESS_DENIED", "No existe acceso de lectura a la ubicación");
  }
  return new FileSystemSecurityError("INVALID", "No fue posible verificar la ubicación");
}

export async function verifyProjectRoot(inputPath: string): Promise<VerifiedRoot> {
  try {
    if (platform() !== "win32") {
      throw new FileSystemSecurityError(
        "UNSUPPORTED",
        "La verificación operativa de Fase 03 solo está validada en Windows",
      );
    }
    validateWindowsRootSyntax(inputPath);
    const lexical = resolve(inputPath);
    assertNotBroadOrProtected(lexical);
    const ancestors: string[] = [];
    for (let current = lexical; dirname(current) !== current; current = dirname(current)) {
      ancestors.unshift(current);
    }
    for (const ancestor of ancestors) {
      if ((await lstat(ancestor)).isSymbolicLink()) {
        throw new FileSystemSecurityError("SYMLINK_OR_REPARSE_POINT", "La ubicación contiene un enlace");
      }
    }
    const originalStat = await lstat(lexical);
    if (!originalStat.isDirectory()) {
      throw new FileSystemSecurityError("INVALID", "La ubicación no es un directorio");
    }
    if (originalStat.isSymbolicLink()) {
      throw new FileSystemSecurityError(
        "SYMLINK_OR_REPARSE_POINT",
        "La raíz no puede ser un enlace simbólico o junction",
      );
    }
    await access(inputPath, constants.R_OK);
    const canonicalPath = await realpath(inputPath);
    if (normalized(canonicalPath) !== normalized(lexical)) {
      throw new FileSystemSecurityError("INVALID", "La ubicación usa un alias físico");
    }
    assertNotBroadOrProtected(canonicalPath);
    const canonicalStat = await lstat(canonicalPath);
    if (!canonicalStat.isDirectory() || canonicalStat.isSymbolicLink()) {
      throw new FileSystemSecurityError(
        "SYMLINK_OR_REPARSE_POINT",
        "La raíz canónica no es un directorio regular",
      );
    }
    const verificationDigest = createHash("sha256")
      .update([
        normalized(canonicalPath),
        String(canonicalStat.dev),
        String(canonicalStat.ino),
        canonicalStat.birthtimeMs.toString(),
      ].join("\0"))
      .digest("hex");
    return { canonicalPath, platform: platform(), verificationDigest };
  } catch (error) {
    throw translate(error);
  }
}

export async function revalidateProjectRoot(
  expectedCanonicalPath: string,
  expectedDigest: string,
): Promise<VerifiedRoot> {
  const verified = await verifyProjectRoot(expectedCanonicalPath);
  if (
    normalized(verified.canonicalPath) !== normalized(expectedCanonicalPath)
    || verified.verificationDigest !== expectedDigest
  ) {
    throw new FileSystemSecurityError(
      "ROOT_CHANGED",
      "La identidad física de la ubicación cambió desde su autorización",
    );
  }
  return verified;
}

export async function assertContainedRegularFile(
  canonicalRoot: string,
  candidate: string,
): Promise<{ canonicalPath: string; size: number; mtimeMs: number; ctimeMs: number; dev: bigint; ino: bigint }> {
  try {
    const lexical = resolve(canonicalRoot, candidate);
    if (!contains(canonicalRoot, lexical)) {
      throw new FileSystemSecurityError("OUTSIDE_ROOT", "El archivo solicitado sale de la raíz");
    }
    if (isAbsolute(candidate) || candidate.split(/[\\/]/u).some((part) => part === "." || part === "..")) {
      throw new FileSystemSecurityError("INVALID", "Se requiere una ruta relativa sin segmentos de navegación");
    }
    validateWindowsRootSyntax(lexical);
    for (let parent = dirname(lexical); contains(canonicalRoot, parent); parent = dirname(parent)) {
      const info = await lstat(parent);
      if (!info.isDirectory() || info.isSymbolicLink()) {
        throw new FileSystemSecurityError("SYMLINK_OR_REPARSE_POINT", "El archivo tiene un ancestro no permitido");
      }
      if (relative(canonicalRoot, parent) === "") break;
    }
    const before = await lstat(lexical, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n) {
      throw new FileSystemSecurityError(
        "SYMLINK_OR_REPARSE_POINT",
        "Solo se permiten archivos regulares sin enlaces",
      );
    }
    const canonicalPath = await realpath(lexical);
    if (!contains(canonicalRoot, canonicalPath) || normalized(lexical) !== normalized(canonicalPath)) {
      throw new FileSystemSecurityError("OUTSIDE_ROOT", "La ruta canónica sale de la raíz");
    }
    if (dirname(canonicalPath) === canonicalPath) {
      throw new FileSystemSecurityError("INVALID", "Archivo inválido");
    }
    return {
      canonicalPath,
      size: Number(before.size),
      mtimeMs: Number(before.mtimeNs) / 1e6,
      ctimeMs: Number(before.ctimeNs) / 1e6,
      dev: before.dev,
      ino: before.ino,
    };
  } catch (error) {
    throw translate(error);
  }
}
