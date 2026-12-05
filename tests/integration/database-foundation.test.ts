import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createPrismaClient, assertTestDatabaseUrl } from "../../packages/database/src/index.js";

loadEnv({ path: resolve(import.meta.dirname, "../../.env"), override: false, quiet: true });

describe("PostgreSQL aislado de pruebas", () => {
  it("dispone del esquema de autenticación en una base _test distinta", async () => {
    const testUrl = assertTestDatabaseUrl(
      process.env.TEST_DATABASE_URL,
      process.env.DATABASE_URL,
    );
    const prisma = createPrismaClient(testUrl);
    try {
      await expect(prisma.user.count()).resolves.toBeGreaterThanOrEqual(0);
      await expect(prisma.session.count()).resolves.toBeGreaterThanOrEqual(0);
      await expect(prisma.account.count()).resolves.toBeGreaterThanOrEqual(0);
      await expect(prisma.verification.count()).resolves.toBeGreaterThanOrEqual(0);
      await expect(prisma.rateLimit.count()).resolves.toBeGreaterThanOrEqual(0);
    } finally {
      await prisma.$disconnect();
    }
  });
});
