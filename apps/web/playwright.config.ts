import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

import { E2E_CLOCK_ENV } from "./e2e/clock";
import { E2E_TOKEN_KEY } from "./e2e/seed-accounts";

// Locally, sign-up's invite code and the database come from .env.local (CI sets them).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Screens, clicked end to end, at phone and laptop size (test cases J1–J8).
// CI runs them against the production build; locally they reuse `pnpm dev`.
// E2E_PORT lets two checkouts run the suite at once.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const PLAID_PORT = PORT + 1;
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    timezoneId: "America/New_York",
    locale: "en-US",
  },
  projects: [
    // An iPhone-sized touch screen (Chromium, so one browser covers both projects).
    { name: "phone", use: { ...devices["iPhone 13"], browserName: "chromium" } },
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    {
      command: CI ? `pnpm exec next start --port ${PORT}` : `pnpm exec next dev --port ${PORT}`,
      url: `http://localhost:${PORT}/sign-in`,
      reuseExistingServer: !CI,
      env: {
        // Passkeys are tied to the address the app runs at.
        AUTH_URL: `http://localhost:${PORT}`,
        // Plaid is the local fake below: no network, no keys (fake values only).
        PLAID_BASE_URL: `http://localhost:${PLAID_PORT}`,
        PLAID_CLIENT_ID: "fake-e2e-client",
        PLAID_SECRET: "fake-e2e-secret",
        PLAID_ENV: "sandbox",
        PLAID_TOKEN_KEY: E2E_TOKEN_KEY,
        // Today is the made-up December's last evening, whatever day the suite runs (e2e/clock.ts).
        ...E2E_CLOCK_ENV,
      },
      timeout: 120_000,
    },
    {
      command: `pnpm exec tsx e2e/fake-plaid-server.ts ${PLAID_PORT}`,
      url: `http://localhost:${PLAID_PORT}`,
      reuseExistingServer: !CI,
    },
  ],
});
