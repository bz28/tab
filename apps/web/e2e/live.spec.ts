import { runDecember } from "./december";
import { expect, screenshot, test } from "./fixtures";
import { seedAccounts } from "./seed-accounts";

/**
 * L1 and L2 end to end, the way a real bank connects: the swap comes back
 * before the history is ready, the history arrives minutes later through
 * Plaid's signed ping, and the screens show it without a reload. The fake
 * Plaid (fake-plaid-server.ts) plays the bank; every name is made up.
 */

const PLAID = `http://localhost:${Number(process.env.E2E_PORT ?? 3100) + 1}`;

test.beforeEach(async ({ workerEmail }) => {
  await runDecember(workerEmail, "--wipe-only");
});
test.afterEach(async ({ page, workerEmail }) => {
  // Hand the account back as other screen tests expect it: no rows, the three seeded accounts.
  await runDecember(workerEmail, "--wipe-only");
  await seedAccounts(page);
});

test("L1 L2 connect a bank: Home says its history is on its way, then shows it, and Activity has it, with no reload", async ({ page, request }, testInfo) => {
  await page.goto("/");
  await expect(page.getByText("Connect a bank to see your month")).toBeVisible();
  // A mark on this page: a reload would wipe it.
  await page.evaluate(() => ((window as unknown as { stillHere: boolean }).stillHere = true));

  // Plaid's window finished: the browser hands its one-time token to the server (what Accounts does after Connect a bank).
  const publicToken = `public-sandbox-e2e-${crypto.randomUUID()}`;
  const connected = await page.request.post("/api/plaid/exchange", { data: { publicToken } });
  expect(connected.ok()).toBe(true);
  // The history isn't ready yet: that's normal, and Home says so on its own.
  const banner = page.getByTestId("sync-banner");
  await expect(banner).toContainText("Pulling your Test Bank history…", { timeout: 25_000 });
  await screenshot(page, testInfo, "home-pulling");
  await openAccounts(page);
  await expect(page.getByTestId("login").filter({ hasText: "Test Checking" }).getByTestId("sync-status")).toContainText("Pulling your Test Bank history…");
  await screenshot(page, testInfo, "accounts-pulling");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Home/ }).first().click();
  await expect(banner).toBeVisible();

  // Minutes later at a real bank: the rows are ready and Plaid pings, signed.
  await request.post(`${PLAID}/e2e/release`, { data: { access_token: publicToken.replace("public-", "access-") } });
  const body = JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: publicToken.replace("public-sandbox-", "item-"), initial_update_complete: true, historical_update_complete: true });
  const { jwt } = (await (await request.post(`${PLAID}/e2e/sign`, { data: { body } })).json()) as { jwt: string };
  const ping = await page.request.post("/api/plaid/webhook", { data: body, headers: { "content-type": "application/json", "plaid-verification": jwt } });
  expect(ping.ok()).toBe(true);

  // Home catches up by itself: the banner goes and the month has the new spend.
  await expect(banner).toHaveCount(0, { timeout: 25_000 });
  await expect(page.getByText("Connect a bank to see your month")).toHaveCount(0);
  await expect(page.getByText("$24.75").first()).toBeVisible();
  // Activity has the rows too, in Tab's categories.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Activity/ }).first().click();
  await expect(page.getByText("Test Coffee Bar").first()).toBeVisible();
  await expect(page.getByText("Test Rides").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);

  // Accounts says it's up to date, with its rows.
  await openAccounts(page);
  const login = page.getByTestId("login").filter({ hasText: "Test Checking" });
  await expect(login.getByTestId("sync-status")).toContainText("Up to date");
  await expect(login.getByTestId("account-row").filter({ hasText: "Test Checking" })).toContainText("2 payments");
  await screenshot(page, testInfo, "accounts-up-to-date");
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
});

/**
 * Accounts the way each width offers it, with no reload (the test checks the page never reloads): the sidebar's
 * Accounts on a laptop; on a phone, Home, then the gear in its header (W7: the bar holds five places).
 */
async function openAccounts(page: import("@playwright/test").Page) {
  const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  const inBar = nav.getByRole("link", { name: "Accounts", exact: true });
  if (await inBar.count()) return inBar.click();
  await nav.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("link", { name: "Accounts & settings" }).click();
}
