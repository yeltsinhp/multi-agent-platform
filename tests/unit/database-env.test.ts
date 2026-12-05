import { describe, expect, it } from "vitest";
import {
  assertTestDatabaseUrl,
  databaseName,
  parseDatabaseUrl,
} from "../../packages/database/src/env.js";

describe("protecciones de configuración PostgreSQL", () => {
  it("acepta una URL PostgreSQL y obtiene su base", () => {
    const url = parseDatabaseUrl("postgresql://user:pass@127.0.0.1:55432/map");
    expect(databaseName(url)).toBe("map");
  });

  it("rechaza protocolos ajenos", () => {
    expect(() => parseDatabaseUrl("mysql://localhost/map")).toThrow("PostgreSQL");
  });

  it("exige sufijo de pruebas", () => {
    expect(() => assertTestDatabaseUrl(
      "postgresql://test:pass@127.0.0.1:55433/map",
      undefined,
    )).toThrow("_test");
  });

  it("impide reutilizar desarrollo como pruebas", () => {
    const url = "postgresql://test:pass@127.0.0.1:55433/map_test";
    expect(() => assertTestDatabaseUrl(url, url)).toThrow("no puede coincidir");
  });
});
