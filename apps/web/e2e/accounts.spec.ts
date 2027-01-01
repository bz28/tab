import { expect, screenshot, test, textContrast } from "./fixtures";
import { addRowNeedingAttention, seedAccounts, setLogin } from "./seed-accounts";

// Each test starts from the same three accounts (disconnecting really changes the database).
test.beforeEach(async ({ page }) => {
  await seedAccounts(page);
  await page.goto("/accounts");
});

const rows = (page: import("@playwright/test").Page) => page.getByTestId("account-row");
const logins = (page: import("@playwright/test").Page) => page.getByTestId("login");
const login = (page: import("@playwright/test").Page, bank: string) => logins(page).filter({ has: page.getByTestId("login-bank").getByText(bank, { exact: true }) });

test("J8 L13 each bank login shows its bank's name, its last sync and whether it's connected, once, over its accounts", async ({ page }) => {
  await expect(logins(page)).toHaveCount(2);
  await expect(page.getByTestId("login-bank")).toHaveText(["Chase", "Venmo"]);
  await expect(rows(page)).toHaveCount(3);
  const chase = login(page, "Chase");
  await expect(chase.getByTestId("account-row")).toHaveText([/Chase Checking ··0193/, /Chase Sapphire ··4821/]);
  // Its last good sync was days ago: it says when, once for the login, and never "Up to date".
  await expect(chase.getByTestId("sync-status")).toHaveCount(1);
  await expect(chase.getByTestId("sync-status")).toContainText("Last synced Dec 28, 10:52 PM");
  await expect(chase).not.toContainText("Up to date");
  const checking = chase.getByTestId("account-row").filter({ hasText: "Chase Checking" });

  const venmo = login(page, "Venmo");
  await expect(venmo).toContainText("Sign in again to keep syncing");
  await expect(venmo).toContainText("Last synced Dec 26, 9:14 AM");
  await expect(venmo.getByTestId("sync-why")).toHaveText("Venmo wants you to sign in again through Plaid. Nothing is lost meanwhile.");
  await expect(venmo.getByRole("button", { name: "Reconnect Venmo" })).toBeVisible();
  // Payments, never "rows"; Disconnect is a plain button on each account.
  await expect(checking).toContainText("0 payments");
  await expect(page.getByText(/\brows?\b/)).toHaveCount(0);
  // One Disconnect per login, not per account.
  await expect(logins(page).getByRole("button", { name: /^Disconnect / })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Disconnect Chase", exact: true })).toHaveCount(1);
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
  const saved = (page: import("@playwright/test").Page) => page.evaluate(() => localStorage.getItem("tab.plaid-login-window"));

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
    expect(JSON.parse((await saved(page)) ?? "{}")).toEqual({ token: "link-sandbox-e2e-fake", itemId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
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
    await page.evaluate(() => localStorage.setItem("tab.plaid-login-window", JSON.stringify({ token: "link-sandbox-e2e-fake", itemId: "00000000-0000-4000-8000-00000000dead" })));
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

  test("K3 a reconnect left open from before windows named their login is lost, never finished as a new bank", async ({ page }) => {
    // Saved the old way: under the old key, naming an account. Read as a window, it would go to /api/plaid/exchange as a new bank.
    await page.evaluate(() => localStorage.setItem("tab.plaid-window", JSON.stringify({ token: "link-sandbox-e2e-fake", accountId: "00000000-0000-4000-8000-000000000001" })));
    await page.goto("/accounts?oauth_state_id=fake-oauth-state-0000");
    await expect(page.getByRole("status")).toHaveText("Your bank sent you back, but Plaid's window had closed. Nothing changed; connect again.");
    expect(await plaidWindow(page)).toBeNull();
  });

  test("K3 back from a bank with no window to pick up says so, and opens nothing", async ({ page }) => {
    await page.goto("/accounts?oauth_state_id=fake-oauth-state-0000");
    await expect(page.getByRole("status")).toHaveText("Your bank sent you back, but Plaid's window had closed. Nothing changed; connect again.");
    await expect(page).toHaveURL(/\/accounts$/);
    expect(await plaidWindow(page)).toBeNull();
  });
});

test("J8 disconnecting and keeping history moves the login to No longer syncing", async ({ page }) => {
  await page.getByRole("button", { name: "Disconnect Chase", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Disconnect Chase?" });
  await expect(dialog).toContainText("Tab stops syncing Chase Checking ··0193 and Chase Sapphire ··4821 and gives up its Plaid access. You can connect them again later.");
  await expect(dialog.getByRole("radio", { name: /Keep its history/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Chase is disconnected. Its history stays in Tab.");
  const stopped = page.getByRole("region", { name: "No longer syncing" });
  await expect(stopped.getByTestId("login")).toHaveCount(1);
  await expect(stopped.getByTestId("sync-status")).toHaveText(/^History kept · last synced Dec 28, 10:52 PM$/);
  await expect(stopped.getByTestId("account-row")).toHaveText([/Chase Checking/, /Chase Sapphire/]);

  // A kept history can still be deleted later.
  await stopped.getByRole("button", { name: "Delete history for Chase" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete Chase's history?" });
  await expect(confirm).toContainText("Payments from Chase Checking ··0193 and Chase Sapphire ··4821 and everything on them");
  await confirm.getByRole("button", { name: "Delete history" }).click();
  await expect(page.getByRole("status")).toHaveText("Chase's history is deleted.");
  await expect(rows(page)).toHaveCount(1);
});

test("J8 disconnecting and deleting history removes the account", async ({ page }) => {
  await page.getByRole("button", { name: "Disconnect Venmo" }).click();

  const dialog = page.getByRole("dialog", { name: "Disconnect Venmo?" });
  await dialog.getByRole("radio", { name: /Delete its history/ }).click();
  await expect(dialog).toContainText("This can't be undone.");
  await dialog.getByRole("button", { name: "Disconnect and delete" }).click();

  await expect(page.getByRole("status")).toHaveText("Venmo is disconnected and its history is deleted.");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).filter({ hasText: "Venmo" })).toHaveCount(0);
});

test("J8 cancelling a disconnect changes nothing, and the next one starts from Keep", async ({ page }) => {
  await page.getByRole("button", { name: "Disconnect Chase", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Delete its history/ }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(rows(page)).toHaveCount(3);

  await page.getByRole("button", { name: "Disconnect Chase", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: /Keep its history/ })).toBeChecked();
});

test("J8 Categories opens from Accounts and leads back", async ({ page }) => {
  // Accounts' own link (the laptop's sidebar lists Categories too, Y11).
  await page.locator("main").getByRole("link", { name: /Categories/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
  await page.locator("main header").getByRole("link", { name: "Accounts", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 the main and the delete buttons are readable in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    expect(await textContrast(page.getByRole("button", { name: "Connect a bank" }))).toBeGreaterThanOrEqual(4.5);

    await page.getByRole("button", { name: "Disconnect Venmo" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: /Delete its history/ }).click();
    const destroy = page.getByRole("button", { name: "Disconnect and delete" });
    expect(await textContrast(destroy)).toBeGreaterThanOrEqual(4.5);
  });
}

test("J8 the disconnect sheet and the dark Accounts screen, for the screenshots", async ({ page }, testInfo) => {
  await page.getByRole("button", { name: "Disconnect Venmo" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /Delete its history/ }).click();
  await expect(page.getByRole("button", { name: "Disconnect and delete" })).toBeVisible();
  await screenshot(page, testInfo, "disconnect", { fullPage: false });

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Disconnect Chase", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Chase Checking ··0193 and Chase Sapphire ··4821");
  await screenshot(page, testInfo, "disconnect-same-login", { fullPage: false });

  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.getByRole("dialog")).toBeHidden();
  await screenshot(page, testInfo, "accounts-dark");
});

test("J8 each login's Disconnect never overlaps Reconnect beside it, and alone it lines up with the text above", async ({ page }, testInfo) => {
  const venmo = login(page, "Venmo");
  const reconnect = await venmo.getByRole("button", { name: "Reconnect Venmo" }).boundingBox();
  const beside = await venmo.getByRole("button", { name: "Disconnect Venmo" }).boundingBox();
  if (!reconnect || !beside) throw new Error("Venmo has no Reconnect or Disconnect");
  if (testInfo.project.name === "phone") expect(beside.x).toBeGreaterThanOrEqual(reconnect.x + reconnect.width);
  const chase = login(page, "Chase");
  const alone = chase.getByRole("button", { name: "Disconnect Chase", exact: true });
  const status = await chase.getByTestId("sync-status").boundingBox();
  const label = await alone.evaluate((b) => {
    const range = document.createRange();
    range.selectNodeContents(b);
    return range.getBoundingClientRect().x;
  });
  if (!status) throw new Error("no status");
  // On a phone it sits under the text: its label starts where the text does.
  if (testInfo.project.name === "phone") expect(Math.abs(label - status.x)).toBeLessThanOrEqual(2);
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

test.describe("a login's state stays until a sync works", () => {
  // Plaid's 500 for the failing login is the point of these tests.
  test.use({ expectedConsoleError: /status of 502/ });

  test("L7 a failed sync says so on its accounts and on Home, still after a reload, and Retry clears it", async ({ page }, testInfo) => {
    await setLogin(page, "Chase", { plaid: "down" });
    await page.getByTestId("sync-now").locator("visible=true").click();
    await expect(page.getByRole("status").filter({ hasText: /^Chase didn't sync\. Tab tries again on its own\.$/ })).toBeVisible({ timeout: 30_000 });
    const checking = login(page, "Chase");
    // One login, one problem: its Retry and why show once, not on each account.
    await expect(checking.getByRole("button", { name: /^Retry/ })).toHaveCount(1);
    await expect(checking.getByTestId("sync-why")).toHaveCount(1);
    await expect(checking.getByTestId("sync-status")).toContainText("Couldn't sync");
    await expect(checking.getByTestId("sync-status")).toContainText("Last synced Dec 28, 10:52 PM");
    await expect(checking.getByTestId("sync-why")).toHaveText(/^Plaid had a problem on its side\. Tab tries again on its own\. Last tried [A-Z][a-z]{2} \d+(, \d{4})?, \d+:\d\d [AP]M\.$/);

    await page.reload();
    await expect(checking.getByTestId("sync-status")).toContainText("Couldn't sync");
    await expect(checking.getByRole("button", { name: "Retry syncing Chase" })).toBeVisible();
    await screenshot(page, testInfo, "accounts-failed");

    await page.goto("/");
    const banner = page.getByTestId("trouble-banner");
    await expect(banner).toContainText("Chase didn't sync. Tab tries again on its own.");
    await expect(banner).toContainText("Venmo needs you to sign in again.");
    await screenshot(page, testInfo, "home-trouble", { fullPage: false });
    await banner.getByRole("link", { name: "Accounts ›" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();

    // Plaid is back: Retry syncs, and the failure goes, here and on Home.
    await setLogin(page, "Chase", { plaid: "up", askedAgo: "long" });
    await checking.getByRole("button", { name: "Retry syncing Chase" }).click();
    await expect(checking.getByTestId("sync-status")).not.toContainText("Couldn't sync", { timeout: 30_000 });
    await expect(checking.getByTestId("sync-why")).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByTestId("trouble-banner")).not.toContainText("Chase");
  });

  test("L9 a login whose saved access Tab can't read says so plainly, offers Disconnect, and Disconnect works", async ({ page }, testInfo) => {
    await setLogin(page, "Chase", { plaid: "unreadable" });
    await page.getByTestId("sync-now").locator("visible=true").click();
    await expect(page.getByRole("status").filter({ hasText: "Chase can't sync any more: see below." })).toBeVisible({ timeout: 30_000 });
    await page.reload();
    const checking = login(page, "Chase");
    await expect(checking.getByTestId("sync-status")).toContainText("Can't sync any more");
    await expect(checking.getByTestId("sync-why")).toContainText("Tab can't read its saved access to this login any more. Disconnect it, then connect the bank again.");
    // Nothing to try again: no Retry, and no Sync now (Venmo waits on a sign-in, and Chase can't sync).
    await expect(checking.getByRole("button", { name: /Retry/ })).toHaveCount(0);
    await expect(page.getByTestId("sync-now")).toHaveCount(0);
    await expect(page.getByText(/try again/i)).toHaveCount(0);
    await screenshot(page, testInfo, "accounts-cant-sync");

    await expect(checking.getByRole("button", { name: /^Disconnect/ })).toHaveCount(1);
    await checking.getByRole("button", { name: "Disconnect Chase", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Disconnect Chase?" });
    await expect(dialog).toContainText("Its payments, splits and links stay in Tab");
    await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Chase is disconnected. Its history stays in Tab.");
    await expect(page.getByRole("region", { name: "No longer syncing" }).getByTestId("account-row")).toHaveText([/Chase Checking/, /Chase Sapphire/]);
  });

  test("L10 Disconnect works while Plaid is down", async ({ page }) => {
    await setLogin(page, "Venmo", { plaid: "down" });
    await page.getByRole("button", { name: "Disconnect Venmo" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Venmo is disconnected. Its history stays in Tab.");
    await page.reload();
    await expect(page.getByRole("region", { name: "No longer syncing" })).toContainText("Venmo");
  });
});

test.describe("a login Plaid can't reopen", () => {
  // The link-token route's 409 is the point of this test.
  test.use({ expectedConsoleError: /status of 409/ });

  test("L9 Reconnect on a login whose saved access Tab can't read says why, and the row says so at once", async ({ page }) => {
    await setLogin(page, "Venmo", { plaid: "unreadable" });
    const venmo = login(page, "Venmo");
    await venmo.getByRole("button", { name: "Reconnect Venmo" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Tab can't reopen this login. Disconnect it, then connect the bank again." })).toBeVisible();
    // Sooner than the screen's own 10-second check: the row and the notice agree right away.
    await expect(venmo.getByTestId("sync-status")).toContainText("Can't sync any more", { timeout: 5_000 });
    await expect(venmo.getByRole("button", { name: "Reconnect Venmo" })).toHaveCount(0);
  });
});
