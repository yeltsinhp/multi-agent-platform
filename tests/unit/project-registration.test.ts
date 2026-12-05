import { describe, expect, it } from "vitest";
import {
  normalizeArchitectureTags,
  normalizeLocalPathForComparison,
  normalizeSlug,
  validateLocalPathSyntax,
} from "../../packages/core/src/project-registration.js";

describe("registro universal de proyectos", () => {
  it.each([
    ["C:\\dev\\api", "c:\\dev\\api"],
    ["c:/dev/Frontend App", "c:\\dev\\frontend app"],
    ["D:\\Investigación\\ML", "d:\\investigación\\ml"],
  ])("acepta y normaliza rutas absolutas sin acceder al disco", (input, expected) => {
    expect(validateLocalPathSyntax(input)).toEqual({
      original: input,
      normalized: expected,
    });
  });

  it.each([
    "proyecto\\relativo",
    ".\\proyecto",
    "C:\\dev\\..\\secreto",
    "\\\\servidor\\share\\repo",
    "\\\\?\\C:\\dev\\repo",
    "\\\\.\\PhysicalDrive0",
    "C:\\",
    "C:\\dev\\\\repo",
    "C:\\dev\\CON",
    "C:\\dev\\aux.txt",
    "C:\\dev\\repo:secret",
    "C:\\dev\\repo.",
    "C:\\dev\\repo ",
    "C:\\dev\\repo\u0000",
  ])("rechaza la variante insegura %s", (input) => {
    expect(() => validateLocalPathSyntax(input)).toThrow("Ruta local inválida");
  });

  it("considera equivalentes separadores, unidad y mayúsculas Windows", () => {
    expect(normalizeLocalPathForComparison("C:\\DEV\\Mi App"))
      .toBe(normalizeLocalPathForComparison("c:/dev/mi app"));
  });

  it("normaliza y deduplica clasificaciones abiertas", () => {
    expect(normalizeArchitectureTags([
      "monolith",
      "REST API",
      "rest-api",
      "custom.architecture",
      "C#",
    ])).toEqual(["MONOLITH", "REST_API", "CUSTOM.ARCHITECTURE", "C#"]);
  });

  it("limita cantidad, longitud y caracteres de etiquetas", () => {
    expect(() => normalizeArchitectureTags(Array.from({ length: 13 }, (_, index) => `TAG${index}`)))
      .toThrow("12");
    expect(() => normalizeArchitectureTags(["x".repeat(41)])).toThrow("40");
    expect(() => normalizeArchitectureTags(["REST/API"])).toThrow("inválida");
  });

  it("genera slugs tecnológicos agnósticos", () => {
    expect(normalizeSlug("  Investigación Ágil + API  ")).toBe("investigacion-agil-api");
  });
});
