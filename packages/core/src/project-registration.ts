export interface ValidatedLocalPath {
  readonly original: string;
  readonly normalized: string;
}

const reservedWindowsNames = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);

function fail(reason: string): never {
  throw new Error(`Ruta local inválida: ${reason}`);
}

export function validateLocalPathSyntax(value: string): ValidatedLocalPath {
  if (value.length === 0 || value.length > 1024) fail("longitud no permitida");
  if (value !== value.trim()) fail("espacios exteriores ambiguos");
  if (/[\u0000-\u001F\u007F]/u.test(value)) fail("caracteres de control");
  if (/^(?:\\\\|\/\/)/u.test(value)) fail("rutas UNC o de red no permitidas");
  if (/^\\\\[?.]\\|^\/\/[?.]\//iu.test(value)) fail("rutas de dispositivo no permitidas");

  const windowsPath = value.replaceAll("/", "\\");
  if (!/^[A-Za-z]:\\/u.test(windowsPath)) fail("se requiere una ruta absoluta con unidad");
  if (windowsPath === `${windowsPath.slice(0, 2)}\\`) fail("la raíz de una unidad no es registrable");
  if (windowsPath.includes("\\\\")) fail("separadores duplicados ambiguos");

  const remainder = windowsPath.slice(3);
  const segments = remainder.split("\\");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    fail("segmentos relativos o vacíos");
  }
  for (const segment of segments) {
    if (/[<>:"|?*]/u.test(segment)) fail("caracteres no permitidos o Alternate Data Stream");
    if (/[. ]$/u.test(segment)) fail("punto o espacio final");
    const baseName = segment.split(".", 1)[0]?.toUpperCase();
    if (baseName !== undefined && reservedWindowsNames.has(baseName)) {
      fail("nombre reservado de Windows");
    }
  }

  return {
    original: value,
    normalized: `${windowsPath[0]?.toUpperCase()}:${windowsPath.slice(2)}`.toLowerCase(),
  };
}

export function normalizeLocalPathForComparison(value: string): string {
  return validateLocalPathSyntax(value).normalized;
}

export function normalizeSlug(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80);
  if (slug.length < 2) throw new Error("No fue posible generar un slug válido");
  return slug;
}

export function normalizeArchitectureTags(values: readonly string[]): string[] {
  if (values.length > 12) throw new Error("Se permiten como máximo 12 etiquetas");
  const normalized = values
    .map((value) => value.normalize("NFKC").trim().toUpperCase()
      .replace(/[\s-]+/gu, "_"))
    .filter((value) => value.length > 0);
  for (const value of normalized) {
    if (value.length > 40) throw new Error("Cada etiqueta admite hasta 40 caracteres");
    if (!/^[\p{L}\p{N}_.+#]+$/u.test(value)) {
      throw new Error(`Etiqueta arquitectónica inválida: ${value}`);
    }
  }
  return [...new Set(normalized)];
}
