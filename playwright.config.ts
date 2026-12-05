import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 60_000,
  use: { browserName: "chromium", baseURL: "http://127.0.0.1:3001" },
});
