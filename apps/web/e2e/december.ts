import type { BrowserContext } from "@playwright/test";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { test as base } from "./fixtures";
import { seedAccounts } from "./seed-accounts";

/** Fixture id → database id, for each kind of thing in the made-up December. */
export interface DecemberIds {
  rows: Record<string, string>;
  people: Record<string, string>;
  categories: Record<string, string>;
  accounts: Record<string, string>;
  startingBalances: Record<string, string>;
}

const app = fileURLToPath(new URL("..", import.meta.url));

/** Runs scripts/e2e-december.ts for one test account: loads a fresh December, or with `--wipe-only` leaves it with nothing at all. */
export const runDecember = (email: string, ...args: string[]) =>
  promisify(execFile)("node_modules/.bin/tsx", ["--conditions=react-server", "scripts/e2e-december.ts", email, ...args], {
    cwd: app,
    env: process.env,
  });

/**
 * Screens that show your money start from a fresh made-up December, loaded
 * into the worker's signed-in account before each test (scripts/e2e-december.ts
 * wipes what the last test left). Tests find rows by their fixture names:
 * `december.rows["tickets"]`.
 */
export const test = base.extend<{ december: DecemberIds }>({
  // Automatic: every test in a file that uses this starts on a fresh December, whether it names it or not,
  // so no test sees an empty account or what the last one left, in any order.
  december: [
    async ({ workerEmail, workerAccount, page }, provide) => {
      const run = (...args: string[]) => runDecember(workerEmail, ...args);
      const { stdout } = await run();
      await provide(JSON.parse(stdout) as DecemberIds);
      // Hand the account back as other screen tests expect it: no rows, the three seeded accounts.
      await run("--wipe-only");
      // A test may have signed out; the account's own cookies sign the page back in for this.
      const { cookies } = JSON.parse(await readFile(workerAccount, "utf8")) as { cookies: Parameters<BrowserContext["addCookies"]>[0] };
      await page.context().addCookies(cookies);
      await seedAccounts(page);
    },
    { auto: true },
  ],
});

export { expect, expectFitsWidth, expectOneMoneyFormat, isPhone, screenshot } from "./fixtures";
