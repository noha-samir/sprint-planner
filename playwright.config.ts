/**
 * Playwright settings for the end-to-end tests. Start them with `npm run e2e`, which prepares the
 * test data and the server first (e2e/run.ts); running Playwright directly has no server or data.
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: ["api/**/*.spec.ts", "ui/**/*.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  use: { baseURL: `http://localhost:${process.env.E2E_PORT ?? 3210}`, trace: "off" },
  projects: [
    { name: "api", testMatch: "api/**/*.spec.ts" },
    { name: "ui", testMatch: "ui/**/*.spec.ts", use: { ...devices["Desktop Chrome"] } },
  ],
});
