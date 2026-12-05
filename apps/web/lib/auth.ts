import { databaseName, getPrisma } from "@multi-agent-platform/database";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { getServerEnv } from "./env.ts";

type Auth = ReturnType<typeof createAuth>;
let authInstance: Auth | undefined;

export function createAuth(options: { allowSignUp?: boolean } = {}) {
  const env = getServerEnv();
  const isolatedBrowserRateLimit = process.env.MAP_BROWSER_TEST === "1"
    && databaseName(env.DATABASE_URL).endsWith("_test");
  return betterAuth({
    appName: "Multi-Agent Platform",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.BETTER_AUTH_URL],
    database: prismaAdapter(getPrisma(), {
      provider: "postgresql",
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: options.allowSignUp !== true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: false,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      storage: isolatedBrowserRateLimit ? "memory" : "database",
      window: 60,
      max: 60,
      customRules: {
        // Los recorridos OWNER/MEMBER de Chromium comparten la IP de loopback.
        "/sign-in/email": { window: 60, max: isolatedBrowserRateLimit ? 16 : 5 },
      },
    },
    advanced: {
      useSecureCookies: process.env.NODE_ENV === "production",
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      },
      ipAddress: {
        // Fase local sin proxy: no confiar en cabeceras aportadas por el cliente.
        ipAddressHeaders: [],
      },
      database: {
        joins: true,
        validateSchema: process.env.NODE_ENV !== "production",
      },
    },
    plugins: [nextCookies()],
    telemetry: { enabled: false },
  });
}

export function getAuth(): Auth {
  authInstance ??= createAuth();
  return authInstance;
}
