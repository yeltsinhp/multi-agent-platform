import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { assertTestDatabaseUrl, databaseName } from "../src/env.ts";

loadEnv({ path: resolve(import.meta.dirname, "../../../.env"), override: false, quiet: true });

const url = assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
console.log(`Base de pruebas validada: ${databaseName(url)}`);
