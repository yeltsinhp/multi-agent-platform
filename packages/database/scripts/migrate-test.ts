import { config as loadEnv } from "dotenv";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { assertTestDatabaseUrl } from "../src/env.ts";

loadEnv({ path: resolve(import.meta.dirname, "../../../.env"), override: false, quiet: true });

const testUrl = assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
const require = createRequire(import.meta.url);
const prismaCli = require.resolve("prisma/build/index.js");
const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
  cwd: new URL("..", import.meta.url),
  env: { ...process.env, DATABASE_URL: testUrl, NODE_ENV: "test" },
  stdio: "inherit",
});
if (result.error !== undefined) throw result.error;
process.exitCode = result.status ?? 1;
