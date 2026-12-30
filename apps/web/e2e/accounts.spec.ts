import { expect, screenshot, test, textContrast } from "./fixtures";
import { addRowNeedingAttention, seedAccounts } from "./seed-accounts";

// Each test starts from the same three accounts (disconnecting really changes the database).
test.beforeEach(async ({ page }) => {
  await seedAccounts(page);
  await page.goto("/accounts");
});

const rows = (page: import("@playwright/test").Page) => page.getByTestId("account-row");

test("J8 each account shows its last sync and whether it's connected", async ({ page }) => {
  await expect(rows(page)).toHaveCount(3);
  const checking = rows(page).filter({ hasText: "Chase Checking" });
  await expect(checking).toContainText("··0193");
  await expect(checking).toContainText("Up to date");
  await expect(checking).toContainText("Synced Dec 28, 10:52 PM");
  await expect(rows(page).filter({ hasText: "Chase Sapphire" })).toContainText("··4821");

  const venmo = rows(page).filter({ hasText: "Venmo" });
  await expect(venmo).toContainText("Sign in again to keep syncing");
  await expect(venmo).toContainText("Last synced Dec 26, 9:14 AM");
  await expect(venmo.getByRole("button", { name: "Reconnect Venmo" })).toBeVisible();
});

test("E10 a row Plaid sent in part-cents is named on its account, kept out of your totals", async ({ page }) => {
  await addRowNeedingAttention(page);
  await page.reload();
  const sapphire = rows(page).filter({ hasText: "Chase Sapphire" });
  await expect(sapphire.getByRole("note")).toHaveText("Cleo AI, Dec 3: Plaid sent 37.474327, which isn't whole cents. It's kept out of your totals.");
  await expect(rows(page).filter({ hasText: "Chase Checking" }).getByRole("note")).toHaveCount(0);
});

test.describe("when Plaid can't be reached", () => {
  test.use({ expectedConsoleError: /status of 502/ });

  test("J8 Connect a bank and Reconnect ask the server for Plaid's window, and say so when Plaid is down", async ({ page }) => {
    const asked: unknown[] = [];
    await page.route("/api/plaid/link-token", async (route) => {
      asked.push(route.request().postDataJSON());
      await route.fulfill({ status: 502, json: { error: "Plaid is down" } });
    });
    const status = page.getByRole("status");
    await page.getByRole("button", { name: "Connect a bank" }).click();
    await expect(status).toHaveText("Couldn't reach Plaid. Nothing changed; try again.");

    await page.getByRole("button", { name: "Reconnect Venmo" }).click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[0]).toEqual({});
    expect(asked[1]).toEqual({ itemId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });
});

test("I2 the page and the server's replies hold no Plaid token", async ({ page }) => {
  const reply = page.waitForResponse("**/api/plaid/link-token");
  await page.getByRole("button", { name: "Reconnect Venmo" }).click();
  const linkToken = await (await reply).text();
  expect(linkToken).toContain("link-sandbox-e2e-fake"); // the one-time token for Plaid's window, from the e2e fake Plaid
  for (const body of [linkToken, await page.content()]) expect(body).not.toMatch(/access-(sandbox|production)-|access_token|v1\.[\w-]{16}\./);
});

test.describe("OAuth banks: Plaid's window picks up where it left off", () => {
  // Plaid's real script is stood in for: it records how the window was opened, and the test plays Plaid's replies.
  const FAKE_PLAID = `window.Plaid = { create(config) { window.plaidWindow = { config, opened: 0 }; return { open() { window.plaidWindow.opened++; }, exit() {}, destroy() {}, submit() {} }; } };`;
  type FakeWindow = { config: { token: string; receivedRedirectUri?: string; onSuccess: (t: string, m: object) => void; onExit: (e: null, m: object) => void }; opened: number };
  const plaidWindow = (page: import("@playwright/test").Page) => page.evaluate(() => {
    const w = (window as unknown as { plaidWindow?: FakeWindow }).plaidWindow;
    return w ? { token: w.config.token, receivedRedirectUri: w.config.receivedRedirectUri ?? null, opened: w.opened } : null;
  });
  const saved = (page: import("@playwright/test").Page) => page.evaluate(() => localStorage.getItem("tab.plaid-window"));

  test.beforeEach(async ({ page }) => {
    await page.route("https://cdn.plaid.com/**", (route) => route.fulfill({ contentType: "application/javascript", body: FAKE_PLAID }));
  });

  test("K3 F2 while Plaid's window is open its one-time token waits in this browser, and goes when it closes", async ({ page }) => {
    await page.getByRole("button", { name: "Connect a bank" }).click();
    await expect.poll(() => plaidWindow(page)).toEqual({ token: "link-sandbox-e2e-fake", receivedRedirectUri: null, opened: 1 });
    expect(JSON.parse((await saved(page)) ?? "null")).toEqual({ token: "link-sandbox-e2e-fake" });
    await page.evaluate(() => (window as unknown as { plaidWindow: FakeWindow }).plaidWindow.config.onExit(null, {}));
    await expect.poll(() => saved(page)).toBeNull();
  });

  test("K3 E9 back from an OAuth bank, the window reopens with the same token and finishes signing in again", async ({ page }) => {
    await page.getByRole("button", { name: "Reconnect Venmo" }).click();
    await expect.poll(async () => (await plaidWindow(page))?.opened).toBe(1);
    expect(JSON.parse((await saved(page)) ?? "{}")).toEqual({ token: "link-sandbox-e2e-fake", accountId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    const asked: unknown[] = [];
    await page.route("/api/plaid/link-token", async (route) => {
      asked.push(route.request().postDataJSON());
      await route.continue();
    });

    // The bank sends you back here, on a fresh page load.
    await page.goto("/accounts?oauth_state_id=fake-oauth-state-0000");
    await expect.poll(() => plaidWindow(page)).toEqual({
      token: "link-sandbox-e2e-fake",
      receivedRedirectUri: expect.stringMatching(/\/accounts\?oauth_state_id=fake-oauth-state-0000$/),
      opened: 1,
    });
    await expect(page).toHaveURL(/\/accounts$/);

    const reconnected: unknown[] = [];
    await page.route("/api/plaid/reconnected", async (route) => {
      reconnected.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true } });
    });
    await page.evaluate(() => (window as unknown as { plaidWindow: FakeWindow }).plaidWindow.config.onSuccess("public-sandbox-e2e-fake", {}));
    await expect(page.getByRole("status")).toHaveText("Venmo is syncing again. Nothing was lost.");
    expect(reconnected).toEqual([{ itemId: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
    expect(asked).toEqual([]); // the same token, not a new one
    expect(await saved(page)).toBeNull();
  });

  test("K3 back from reconnecting an account that's gone meanwhile says so, and never connects it as a new bank", async ({ page }) => {
    await page.evaluate(() => localStorage.setItem("tab.plaid-window", JSON.stringify({ token: "link-sandbox-e2e-fake", accountId: "00000000-0000-4000-8000-00000000dead" })));
    const exchanged: unknown[] = [];
    await page.route("/api/plaid/exchange", async (route) => {
      exchanged.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto("/accounts?oauth_state_id=fake-oauth-state-0000");
    await expect(page.getByRole("status")).toHaveText("Your bank sent you back, but Plaid's window had closed. Nothing changed; connect again.");
    expect(await plaidWindow(page)).toBeNull();
    expect(await saved(page)).toBeNull();
    expect(exchanged).toEqual([]);
  });

  test("K3 back from a bank with no window to pick up says so, and opens nothing", async ({ page }) => {
    await page.goto("/accounts?oauth_state_id=fake-oauth-state-0000");
    await expect(page.getByRole("status")).toHaveText("Your bank sent you back, but Plaid's window had closed. Nothing changed; connect again.");
    await expect(page).toHaveURL(/\/accounts$/);
    expect(await plaidWindow(page)).toBeNull();
  });
});

test("J8 disconnecting and keeping history moves the account to No longer syncing", async ({ page }) => {
  await page.getByRole("button", { name: "More for Chase Checking ··0193" }).click();
  await page.getByRole("menuitem", { name: "Disconnect…" }).click();

  const dialog = page.getByRole("dialog", { name: "Disconnect Chase Checking ··0193?" });
  await expect(dialog).toContainText("Chase Sapphire ··4821 is on the same bank login, so it disconnects too.");
  await expect(dialog.getByRole("radio", { name: /Keep its history/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Chase Checking is disconnected. Its history stays in Tab.");
  const stopped = page.getByRole("region", { name: "No longer syncing" });
  await expect(stopped.getByTestId("account-row")).toHaveText([/Chase Checking.*History kept/, /Chase Sapphire.*History kept/]);

  // A kept history can still be deleted later.
  await stopped.getByRole("button", { name: "More for Chase Checking ··0193" }).click();
  await page.getByRole("menuitem", { name: "Delete history…" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete Chase Checking ··0193's history?" });
  await expect(confirm).toContainText("Chase Sapphire ··4821's history goes too");
  await confirm.getByRole("button", { name: "Delete history" }).click();
  await expect(page.getByRole("status")).toHaveText("Chase Checking's history is deleted.");
  await expect(rows(page)).toHaveCount(1);
});

test("J8 disconnecting and deleting history removes the account", async ({ page }) => {
  await page.getByRole("button", { name: "More for Venmo" }).click();
  await page.getByRole("menuitem", { name: "Disconnect…" }).click();

  const dialog = page.getByRole("dialog", { name: "Disconnect Venmo?" });
  await dialog.getByRole("radio", { name: /Delete its history/ }).click();
  await expect(dialog).toContainText("This can't be undone.");
  await dialog.getByRole("button", { name: "Disconnect and delete" }).click();

  await expect(page.getByRole("status")).toHaveText("Venmo is disconnected and its history is deleted.");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).filter({ hasText: "Venmo" })).toHaveCount(0);
});

test("J8 cancelling a disconnect changes nothing, and the next one starts from Keep", async ({ page }) => {
  await page.getByRole("button", { name: "More for Chase Sapphire ··4821" }).click();
  await page.getByRole("menuitem", { name: "Disconnect…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Delete its history/ }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(rows(page)).toHaveCount(3);

  await page.getByRole("button", { name: "More for Chase Sapphire ··4821" }).click();
  await page.getByRole("menuitem", { name: "Disconnect…" }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: /Keep its history/ })).toBeChecked();
});

test("J8 Categories opens from Accounts and leads back", async ({ page }) => {
  await page.getByRole("link", { name: /Categories/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
  await page.getByRole("link", { name: "Accounts", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 the main and the delete buttons are readable in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    expect(await textContrast(page.getByRole("button", { name: "Connect a bank" }))).toBeGreaterThanOrEqual(4.5);

    await page.getByRole("button", { name: "More for Venmo" }).click();
    await page.getByRole("menuitem", { name: "Disconnect…" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: /Delete its history/ }).click();
    const destroy = page.getByRole("button", { name: "Disconnect and delete" });
    expect(await textContrast(destroy)).toBeGreaterThanOrEqual(4.5);
  });
}

test("J8 the disconnect sheet and the dark Accounts screen, for the screenshots", async ({ page }, testInfo) => {
  await page.getByRole("button", { name: "More for Venmo" }).click();
  await page.getByRole("menuitem", { name: "Disconnect…" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /Delete its history/ }).click();
  await expect(page.getByRole("button", { name: "Disconnect and delete" })).toBeVisible();
  await screenshot(page, testInfo, "disconnect", { fullPage: false });

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More for Chase Checking ··0193" }).click();
  await page.getByRole("menuitem", { name: "Disconnect…" }).click();
  await expect(page.getByRole("dialog")).toContainText("on the same bank login");
  await screenshot(page, testInfo, "disconnect-same-login", { fullPage: false });

  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.getByRole("dialog")).toBeHidden();
  await screenshot(page, testInfo, "accounts-dark");
});

test("J8 every account's icon lines up with the top of its name, even on the taller Reconnect row", async ({ page }) => {
  // Measure only once every row is on screen (visible, not just in the page).
  await expect(rows(page)).toHaveCount(3);
  for (const row of await rows(page).all()) {
    await expect(row).toBeVisible();
    const icon = await row.getByTestId("account-icon").boundingBox();
    const name = await row.getByTestId("account-name").boundingBox();
    if (!icon || !name) throw new Error("account row has no icon or name");
    expect(Math.abs(icon.y - name.y), await row.getByTestId("account-name").innerText()).toBeLessThanOrEqual(1);
  }
});
