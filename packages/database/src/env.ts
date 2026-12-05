import { z } from "zod";

const postgresUrlSchema = z.string().url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "postgresql:" || protocol === "postgres:";
}, "Debe ser una URL de PostgreSQL");

export function parseDatabaseUrl(value: string | undefined, name = "DATABASE_URL"): string {
  const result = postgresUrlSchema.safeParse(value);
  if (!result.success) {
    throw new Error(`${name} no está configurada con una URL PostgreSQL válida`);
  }
  return result.data;
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
}

export function assertTestDatabaseUrl(
  testUrlValue: string | undefined,
  developmentUrlValue: string | undefined,
): string {
  const testUrl = parseDatabaseUrl(testUrlValue, "TEST_DATABASE_URL");
  const testName = databaseName(testUrl);
  if (!testName.endsWith("_test")) {
    throw new Error("La base de pruebas debe terminar en _test");
  }
  if (developmentUrlValue !== undefined) {
    const developmentUrl = parseDatabaseUrl(developmentUrlValue);
    if (testUrl === developmentUrl || databaseName(developmentUrl) === testName) {
      throw new Error("La base de pruebas no puede coincidir con desarrollo");
    }
  }
  return testUrl;
}
