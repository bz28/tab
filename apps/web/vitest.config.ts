import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // "server-only" throws outside Next's server bundle; tests run on the server anyway.
      "server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
    },
  },
  test: {
    // Unit tests only; e2e/ holds the Playwright tests (pnpm test:e2e).
    include: ["src/**/*.test.{ts,tsx}"],
    // The write path's tests run many changes against Postgres, each in its own transaction.
    testTimeout: 30_000,
    env: {
      // Fake values: the sweep never reaches the database (signed out, nothing is queried).
      // A real test database, when there is one, is passed on as TEST_DATABASE_URL.
      TEST_DATABASE_URL: process.env.DATABASE_URL ?? "",
      AUTH_SECRET: "test-secret-not-real-0123456789abcdef",
      AUTH_URL: "http://localhost:3000",
      SIGNUP_CODE: "fake-invite-code-0123456789",
      DATABASE_URL: process.env.DATABASE_URL ?? "postgres://nobody@127.0.0.1:1/none",
      // Fake Plaid settings: no test here calls the real Plaid (the live sandbox test reads .env.local itself).
      PLAID_CLIENT_ID: "fake-client-id",
      PLAID_SECRET: "fake-secret",
      PLAID_ENV: "sandbox",
      PLAID_TOKEN_KEY: Buffer.alloc(32, 3).toString("base64"),
      CRON_SECRET: "fake-cron-secret-0123456789",
    },
  },
});
