import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Locally, sign-up's invite code and the database come from .env.local (CI sets them).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Screens, clicked end to end, at phone and laptop size (test cases J1–J8).
// CI runs them against the production build; locally they reuse `pnpm dev`.
// E2E_PORT lets two checkouts run the suite at once.
const PORT = Number(process.env.E2E_PORT ?? 3100);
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
  webServer: {
    command: CI ? `pnpm exec next start --port ${PORT}` : `pnpm exec next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/sign-in`,
    reuseExistingServer: !CI,
    // Passkeys are tied to the address the app runs at.
    env: { AUTH_URL: `http://localhost:${PORT}` },
    timeout: 120_000,
  },
});
