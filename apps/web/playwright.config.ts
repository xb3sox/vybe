import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

import "./e2e/env";
import { authStatePath } from "./e2e/constants";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const PORT = process.env.PORT ?? "3200";
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
const isCI = Boolean(process.env.CI);

/*
 * One browser (Chromium): the journeys are about Vybe, not about the engine, and a
 * three-browser matrix tripled the CI time. Mobile journeys use a phone profile.
 * The suite expects a seeded database and the production build running with
 * NODE_ENV=test (fake payment provider); see `e2e/README` in `docs/quality`.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/test-results",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: 1,
  globalSetup: "./e2e/setup/global-setup.ts",
  reporter: isCI
    ? [
        ["html", { open: "never", outputFolder: "./e2e/playwright-report" }],
        ["github"],
      ]
    : [
        ["html", { open: "never", outputFolder: "./e2e/playwright-report" }],
        ["list"],
      ],
  use: {
    baseURL,
    trace: isCI ? "retain-on-failure" : "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "setup",
      testMatch: /setup\/.*\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "desktop",
      testMatch: /specs\/.*\.spec\.ts/,
      testIgnore: [/\.authenticated\.spec\.ts/, /\.mobile\.spec\.ts/],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      testMatch: /specs\/.*\.mobile\.spec\.ts/,
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "desktop-authenticated",
      testMatch: /specs\/.*\.authenticated\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], storageState: authStatePath },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `pnpm exec dotenv -c -e .env.local -e apps/web/.env.local -- cross-env NODE_ENV=test pnpm --filter web start`,
        cwd: repoRoot,
        reuseExistingServer: true,
        url: `${baseURL}/api/status`,
        timeout: 120_000,
      },
});
