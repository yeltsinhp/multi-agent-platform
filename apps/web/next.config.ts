import type { NextConfig } from "next";
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

loadEnv({ path: resolve(import.meta.dirname, "../../.env"), override: false, quiet: true });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/adapter-pg", "pg"],
  transpilePackages: [
    "@multi-agent-platform/database",
    "@multi-agent-platform/opencode-adapter",
  ],
};

export default nextConfig;
