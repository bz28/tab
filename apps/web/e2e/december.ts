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

export { expect, expectFitsWidth, expectOneMoneyFormat, isPhone, putInSplit, screenshot } from "./fixtures";

/** Waits until To review's drafts have reached the server (the screen is busy until they land). */
export async function draftsLanded(page: import("@playwright/test").Page) {
  const { expect } = await import("@playwright/test");
  await expect(page.locator('[data-testid="review-screen"][aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
}

/**
 * Save every To review answer (answers on cards aren't saved until you do): the summary's Save, one tap, then
 * what it saved. Returns the summary's lines as they read before saving.
 */
export async function confirmDrafts(page: import("@playwright/test").Page): Promise<string[]> {
  const { expect } = await import("@playwright/test");
  // A draft just answered is on its way to the server: let it land before leaving the page.
  await draftsLanded(page);
  // The summary lists what Save will save; Save is one tap, and what it saved is the confirmation.
  await page.goto("/review?summary=1");
  await page.waitForLoadState("networkidle");
  const summary = page.getByTestId("review-summary");
  await expect(summary).toBeVisible();
  const lines = await page.getByTestId("summary-line").allInnerTexts();
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("review-saved").or(page.getByTestId("review-notice"))).toBeVisible({ timeout: 15_000 });
  return lines;
}

/** A person's page folds what's settled under "Paid back · N": opens it (if it's there and closed) to reach those lines. */
export async function openPaidBack(page: import("@playwright/test").Page) {
  // The page is on screen first (a tap from People lands a moment later than the network goes quiet).
  await page.getByTestId("person-card").waitFor();
  await page.getByTestId("person-open").or(page.getByText(/^Nothing with .* yet\.$/)).first().waitFor();
  const fold = page.getByTestId("person-paid-back");
  if ((await fold.count()) === 0) return;
  if ((await fold.getAttribute("open")) === null) await fold.locator("summary").click();
}
