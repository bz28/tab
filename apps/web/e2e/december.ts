import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { test as base } from "./fixtures";

/** Fixture id → database id, for each kind of thing in the made-up December. */
export interface DecemberIds {
  rows: Record<string, string>;
  people: Record<string, string>;
  categories: Record<string, string>;
  accounts: Record<string, string>;
  startingBalances: Record<string, string>;
}

const app = fileURLToPath(new URL("..", import.meta.url));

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
    async ({ workerEmail, workerAccount }, provide) => {
      void workerAccount; // the account must exist before it gets data
      const { stdout } = await promisify(execFile)(
        "node_modules/.bin/tsx",
        ["--conditions=react-server", "scripts/e2e-december.ts", workerEmail],
        { cwd: app, env: process.env },
      );
      await provide(JSON.parse(stdout) as DecemberIds);
    },
    { auto: true },
  ],
});

export { expect, expectFitsWidth, isPhone, screenshot } from "./fixtures";
