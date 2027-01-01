import { expect, screenshot, test } from "./fixtures";
import { seedAccounts, setLogin } from "./seed-accounts";

// The three seeded logins, as fresh: Chase connected (the local fake Plaid answers), Venmo waiting on a sign-in.
test.beforeEach(async ({ page }) => {
  await seedAccounts(page);
  await page.goto("/accounts");
  await page.waitForLoadState("networkidle");
});

// Asking again within the minute is refused (429), on purpose.
test.use({ expectedConsoleError: /status of 429/ });

test("M8 Sync now checks each login right away, and says so", async ({ page }, testInfo) => {
  await expect(page.getByTestId("sync-copy")).toHaveText(/Tab checks your bank a few times a day and every morning; Sync now checks right away\./);
  const sync = page.getByTestId("sync-now").locator("visible=true");
  await sync.click();
  // Each login says "Checking now…" until its answer is back, then the screen says what came of it.
  await expect(page.getByTestId("sync-status").filter({ hasText: "Checking now…" }).first()).toBeVisible();
  // Nothing waits for you while it checks: no amber, one word for it.
  await expect(page.getByText("Syncing…")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /Up to date: nothing new yet\.|new payments?\.|Still pulling Chase's history\./ })).toBeVisible({ timeout: 30_000 });
  await screenshot(page, testInfo, "accounts-sync-now");
  // Asked again within the minute: it waits, and says for how long.
  await sync.click();
  await expect(page.getByRole("status").filter({ hasText: /was just checked: try again in \d+ seconds?\./ })).toBeVisible({ timeout: 30_000 });
});

test("L14 Sync now's words match the logins' rows: a login still pulling its history is never \"Up to date\"", async ({ page }, testInfo) => {
  await setLogin(page, "Chase", { history: "pulling" });
  await page.reload();
  const chase = page.getByTestId("login").filter({ has: page.getByTestId("login-bank").getByText("Chase", { exact: true }) });
  await expect(chase.getByTestId("sync-status")).toContainText("Pulling your Chase history…");
  await page.getByTestId("sync-now").locator("visible=true").click();
  const notice = page.getByRole("status").filter({ hasText: "Still pulling Chase's history." });
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toHaveText("Still pulling Chase's history.");
  await expect(page.getByText("Up to date")).toHaveCount(0);
  // The row says the same, once for the login, over each of its accounts.
  await expect(chase.getByTestId("sync-status")).toHaveCount(1);
  await expect(chase.getByTestId("sync-status")).toContainText("Pulling your Chase history…");
  await screenshot(page, testInfo, "accounts-sync-now-pulling");
});
