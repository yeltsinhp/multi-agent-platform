import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.ts";
import { parseDatabaseUrl } from "./env.ts";

const globalDatabase = globalThis as typeof globalThis & {
  multiAgentPrisma?: PrismaClient;
};

export function createPrismaClient(databaseUrl: string): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: parseDatabaseUrl(databaseUrl),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    max: 10,
  });
  return new PrismaClient({ adapter });
}

export function getPrisma(): PrismaClient {
  if (globalDatabase.multiAgentPrisma !== undefined) return globalDatabase.multiAgentPrisma;
  const client = createPrismaClient(parseDatabaseUrl(process.env.DATABASE_URL));
  // Next.js can load multiple server bundles in the same process.
  globalDatabase.multiAgentPrisma = client;
  return client;
}
