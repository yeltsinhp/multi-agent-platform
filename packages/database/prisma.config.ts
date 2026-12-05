import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(here, "../../.env"), override: false, quiet: true });

export default defineConfig({
  schema: resolve(here, "prisma/schema.prisma"),
  migrations: {
    path: resolve(here, "prisma/migrations"),
  },
  datasource: {
    // Permite generar el cliente sin secretos ni una base activa.
    url: process.env.DATABASE_URL
      ?? "postgresql://invalid:invalid@127.0.0.1:1/map_unconfigured",
  },
});
