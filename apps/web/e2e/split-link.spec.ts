import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, screenshot, test } from "./december";

/**
 * The Split, Link, share and People screens, clicked end to end on a fresh
 * made-up December at phone and laptop size (J4, J5, and the screen parts
 * of B1–B5, C1–C16 and H3). Every amount on these screens comes from the
 * server; these tests check what it shows and what it saved.
 */

// Each test loads a fresh December and makes several saves, each a trip to the server.
test.describe.configure({ timeout: 90_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** A person's line ("You" is yours: other lines say "owes you"). */
const line = (page: Page, name: string) =>
  name === "You" ? page.locator('[data-testid="split-line"][data-person="me"]') : page.getByTestId("split-line").filter({ hasText: name });
/** The sheet's Save: "Save split" on Split, "Save" on Link and a share. */
const bar = (page: Page) => page.getByRole("button", { name: /^Save( split)?$/ });
/**
 * Waits for a save to finish: its notice shows only once the saved sheet is back from the server
 * (a busy dev server can take a while, so this waits on that state, not on a clock).
 */
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();

async function addSomeone(page: Page, name: string) {
  await page.getByRole("button", { name: "Add someone" }).click();
  await page.getByRole("button", { name, exact: true }).click();
}

/** Each person's line, as "Name $x.xx". */
async function lines(page: Page) {
  return (await page.getByTestId("split-line").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
}

test("J4 split, remove Jordan, relink his payment", async ({ page, december }, testInfo) => {
  const wholeFoods = december.rows["whole-foods"];
  const gift = december.rows["venmo-jordan-gift"];

  // Split Whole Foods ($86.40) four ways, to the cent.
  await open(page, `/activity/${wholeFoods}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  for (const name of ["Alex Chen", "Sam Park", "Jordan Lee"]) await addSomeone(page, name);
  await expect(line(page, "Jordan Lee")).toContainText("$21.60");
  await expect(line(page, "You")).toContainText("$21.60");
  await bar(page).click();
  await saved(page, "Split saved");

  // Jordan pays his share: link his $25 Venmo from the share.
  await line(page, "Jordan Lee").getByRole("link", { name: "Jordan Lee" }).click();
  await page.waitForURL(/\/share\//);
  await expect(page.getByRole("heading", { level: 1, name: "Jordan Lee's share" })).toBeVisible();
  const payment = page.getByTestId("money-in").first();
  await expect(payment, "his own money in comes first").toContainText("Jordan Lee");
  await payment.click();
  await expect(page.getByText(/Links \$21\.60 · settled/)).toBeVisible();
  await bar(page).click();
  await saved(page, "Linked to Jordan Lee's share");
  await expect(page.getByTestId("settled")).toContainText("$21.60");

  // Remove Jordan: his $21.60 spreads across everyone left, and his payment will come loose.
  await open(page, `/activity/${wholeFoods}/split`);
  await line(page, "Jordan Lee").getByRole("button", { name: "Remove Jordan Lee" }).click();
  await expect(line(page, "Jordan Lee")).toHaveCount(0);
  await expect(line(page, "You")).toContainText("$28.80");
  await expect(page.getByText(/When you save: Jordan Lee's \$21\.60 payback is no longer linked/)).toBeVisible();
  await screenshot(page, testInfo, "split-remove");
  await bar(page).click();
  await saved(page, "Removed Jordan Lee");
  const flag = page.getByTestId("loose");
  await expect(flag).toContainText("Jordan Lee's $21.60 payback is no longer linked");
  await expect(line(page, "Alex Chen")).toContainText("$28.80");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "split-loose");

  // Relink it: to what Jordan still owes (his half of Lilia).
  await flag.getByRole("link", { name: "Relink it" }).click();
  await page.waitForURL(new RegExp(`/activity/${gift}/link`));
  await expect(page.getByRole("heading", { level: 1, name: "Link" })).toBeVisible();
  await page.getByRole("button", { name: /Jordan Lee/ }).click();
  await expect(page.getByTestId("piece")).toHaveText([/Lilia.*\$20\.00/]);
  await expect(page.getByTestId("link-left")).toContainText("$5.00 left");
  await bar(page).click();
  await saved(page, "Linked");
  await expect(page.getByTestId("loose"), "relinking clears the flag").toHaveCount(0);
  // Jordan owes nothing now: the sheet moves on to who still does (its preview settles), with no refusal showing.
  await expect(page.getByTestId("link-left")).toBeVisible();
  await expect(page.getByTestId("link-problem")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Jordan Lee/ })).toHaveCount(0);
  await expect(page.getByTestId("linked")).toContainText("$20.00");

  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Jordan Lee" })).toContainText("settled");
});

test("J5 link $150 to Alex as a person, then change one piece by hand", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  await expect(page.getByRole("radio", { name: "A person" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: /Alex Chen/ }).click();
  // C10: his oldest open shares first, each piece shown: the starting balance, then Los Tacos.
  await expect(page.getByTestId("piece")).toHaveText([/Starting balance.*\$40\.00/, /Los Tacos No\. 1.*\$40\.00/]);
  await expect(page.getByTestId("link-left")).toContainText("$70.00 left");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "link-person");

  await page.getByRole("button", { name: "Change an amount" }).click();
  await expect(page.getByRole("radio", { name: "Pick purchases" })).toHaveAttribute("aria-checked", "true");
  const tacos = page.getByLabel("Amount for Alex Chen · Los Tacos No. 1");
  await expect(tacos).toHaveValue("40.00");
  await tacos.fill("30");
  await expect(page.getByTestId("link-left")).toContainText("$80.00 left");
  await screenshot(page, testInfo, "link-pick");
  await bar(page).click();
  await saved(page, "Linked");
  await expect(page.getByTestId("linked")).toHaveText([/Starting balance.*\$40\.00/, /Los Tacos No\. 1.*\$30\.00/]);

  // H3: Alex's card adds up, all time.
  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Alex Chen" })).toContainText("$10.00");
  await screenshot(page, testInfo, "people-owed");
  await page.getByTestId("person").filter({ hasText: "Alex Chen" }).click();
  await page.waitForURL(/\/people\/[^/]+$/);
  await expect(page.getByTestId("card-sum")).toContainText("$150.00 − $140.00 = $10.00 owed.");
  await expect(page.getByTestId("person-item").first()).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "person");
});

test("B1 B4 add a 4th person to an even split, then remove him: shares to the cent", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  await addSomeone(page, "Jordan Lee");
  await expect(line(page, "Jordan Lee")).toContainText("$50.00");
  await bar(page).click();
  await saved(page, "Split saved");
  await line(page, "Jordan Lee").getByRole("button", { name: "Remove Jordan Lee" }).click();
  await expect.poll(() => lines(page)).toEqual([
    expect.stringContaining("$66.67"),
    expect.stringContaining("$66.67"),
    expect.stringContaining("$66.66"),
  ]);
});

test("B6 nothing is called wrong before you try to save, and Save says what's missing", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await expect(page.getByRole("radio", { name: "Custom" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Jordan Lee: not in it" }).click();
  await expect(line(page, "Jordan Lee")).toBeVisible();
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(bar(page)).toBeEnabled();
  await bar(page).click();
  await expect(page.getByTestId("split-problem")).toHaveText("Type an amount for Jordan Lee");
  // Even fills everyone in: the problem goes, and the odd cent is said out loud.
  await page.getByRole("radio", { name: "Even" }).click();
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(page.getByTestId("odd-cent")).toHaveCount(0); // $200.00 in four is $50.00 each
  await page.getByRole("button", { name: "Remove Jordan Lee" }).click();
  await expect(page.getByTestId("odd-cent")).toHaveText("$200.00 doesn't split into three evenly, so Sam's share is a cent less.");
});

test("B6 Save on a split you haven't changed saves nothing, even before the preview is back", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await bar(page).click();
  await expect(page.getByText("No changes")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Split saved" })).toHaveCount(0);
});

test("B6 Save on a To review row's unchanged split saves it, so it counts as reviewed", async ({ page }) => {
  await open(page, "/activity?view=review");
  // A charge waiting for review (money in has nothing to split).
  const first = page.getByTestId("activity-row").filter({ hasText: "−$" }).first();
  const rowId = (await first.getAttribute("data-row-id")) ?? "";
  await open(page, `/activity/${rowId}/split`);
  await expect(page.getByText("No changes")).toHaveCount(0);
  await bar(page).click();
  await saved(page, "Split saved");
  await open(page, "/activity?view=review");
  await expect(page.locator(`[data-testid="activity-row"][data-row-id="${rowId}"]`)).toHaveCount(0);
});

test("B6 a Save tapped before the preview is back holds the sheet still, then saves just that", async ({ page }) => {
  await open(page, "/activity?view=review");
  const rowId = (await page.getByTestId("activity-row").filter({ hasText: "−$" }).first().getAttribute("data-row-id")) ?? "";
  // Slow every server action (the preview and the save) so the tap lands while the preview is still out.
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto(`/activity/${rowId}/split`);
  await expect(page.getByRole("heading", { level: 1, name: "Split" })).toBeVisible();
  await bar(page).click();
  await expect(page.getByText("Checking…")).toBeVisible();
  // Nothing can change under the tapped Save.
  // Checked at once, while the preview is still out (a retrying check would pass later, once the save itself is busy).
  expect(await page.getByRole("button", { name: "Alex Chen: not in it" }).isDisabled()).toBe(true);
  await saved(page, "Split saved");
  await expect(line(page, "Alex Chen")).toHaveCount(0);
});

test("B2 custom you $100, Alex $60, Sam $40; remove Sam: you $125, Alex $75", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await expect(page.getByRole("radio", { name: "Custom" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("You's share").fill("100");
  await page.getByLabel("Alex Chen's share").fill("60");
  // Amounts that don't add up yet show the gap as quiet help while you type (not an error before you try);
  // Save (never greyed out) then calls it out and saves nothing until they do.
  await expect(page.getByTestId("split-help")).toContainText("$30.00 gap");
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(bar(page)).toBeEnabled();
  await bar(page).click();
  await expect(page.getByTestId("split-problem")).toContainText("$30.00 gap");
  await expect(page.getByRole("status").filter({ hasText: "Split saved" })).toHaveCount(0);
  await page.getByLabel("Sam Park's share").fill("40");
  await bar(page).click();
  await saved(page, "Split saved");
  await expect(page.getByText("No changes")).toBeVisible();
  // Alex's $70 Venmo paid more than his $60 share: it came loose, flagged with a way to relink it.
  await expect(page.getByTestId("loose")).toContainText("Alex Chen's $70.00 payback is no longer linked");
  await line(page, "Sam Park").getByRole("button", { name: "Remove Sam Park" }).click();
  await expect(line(page, "You")).toContainText("$125.00");
  await expect(line(page, "Alex Chen")).toContainText("$75.00");
  await bar(page).click();
  await saved(page, "Removed Sam Park");
});

test("B5 remove everyone but you: it becomes just me", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["dinner-tacos"]}/split`);
  await line(page, "Alex Chen").getByRole("button", { name: "Remove Alex Chen" }).click();
  await expect(line(page, "You")).toContainText("$80.00");
  await bar(page).click();
  await saved(page, "Removed Alex Chen");
  await expect(page.getByRole("radio", { name: "Just me" })).toHaveAttribute("aria-checked", "true");
});

test("C6 picking more than came in: Save waits, \"$X over\"", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-40"]}/link`);
  await page.getByRole("radio", { name: "Pick purchases" }).click();
  await page.getByLabel("Amount for Alex Chen · Los Tacos No. 1").fill("40");
  await page.getByLabel("Amount for Sam Park · Ticketmaster").fill("10");
  await expect(page.getByTestId("link-problem")).toContainText("$10.00 over");
  await expect(bar(page)).toBeDisabled();
});

test("C15 one payment for two people fills in tick order, and either amount can change", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-100"]}/link`);
  await page.getByRole("radio", { name: "Pick purchases" }).click();
  const sam = page.getByTestId("open-share").filter({ hasText: "Ticketmaster" });
  await sam.getByRole("checkbox").check();
  await page.getByTestId("open-share").filter({ hasText: "Los Tacos" }).getByRole("checkbox").check();
  await expect(page.getByLabel("Amount for Sam Park · Ticketmaster")).toHaveValue("70.00");
  await expect(page.getByLabel("Amount for Alex Chen · Los Tacos No. 1")).toHaveValue("30.00");
  await expect(page.getByTestId("link-left")).toContainText("Every dollar is linked");
});

test("C12 C13 a share paid in cash, another on me (now your spend)", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/share/${december.people["sam"]}`);
  await page.getByRole("radio", { name: /Paid in cash/ }).click();
  await bar(page).click();
  await saved(page, "Marked paid in cash");
  await expect(page.getByTestId("settled")).toContainText("Paid in cash");

  await open(page, `/activity/${december.rows["dinner-tacos"]}/share/${december.people["alex"]}`);
  await page.getByRole("radio", { name: /On me/ }).click();
  await expect(page.getByText("$40.00 becomes your spend")).toBeVisible();
  await bar(page).click();
  await saved(page, "Alex Chen's share is on you");
  await expect(page.getByTestId("settled")).toContainText("now your spend");
  // C9: taking it off puts it back.
  await page.getByTestId("settled").getByRole("button", { name: "Undo" }).click();
  await saved(page, "No longer on you");
  await expect(page.getByText("Still owes", { exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: /On me/ })).toBeVisible();
});

test("C14 C16 not a payback becomes Income; the $X left can be counted as income", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["deposit"]}/link`);
  await page.getByRole("radio", { name: "Not a payback" }).click();
  await bar(page).click();
  await saved(page, "Counted as income");

  await open(page, `/activity/${december.rows["venmo-alex-160"]}/link`);
  await page.getByRole("button", { name: /Alex Chen/ }).click();
  await expect(page.getByTestId("link-left")).toContainText("$80.00 left");
  await bar(page).click();
  await saved(page, "Linked");
  await page.getByLabel("Count the $80.00 left as income").check();
  await saved(page, "The $80.00 left counts as income");
  await expect(page.getByLabel("Count the $80.00 left as income")).toBeChecked();
});

test("a refund and a transfer say why there's nothing to link or split", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["carbone-refund"]}/link`);
  await expect(page.getByText(/This is a refund: it lowers its charge/)).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await open(page, `/activity/${december.rows["card-payment-out"]}/split`);
  await expect(page.getByTestId("split-transfer")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("G11 a row from before Tab, split from its own screen: counts as reviewed, and the row shows the split", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["nov-dinner"]}`);
  await expect(page.getByRole("heading", { level: 1, name: "Via Carota" })).toBeVisible();
  await expect(page.getByTestId("before-tab-note")).toBeVisible();
  await page.getByRole("link", { name: "Split" }).click();
  await page.waitForURL(/\/split/);
  await expect(page.getByRole("heading", { level: 1, name: "Split" })).toBeVisible();
  await page.getByRole("radio", { name: "Even" }).click();
  await addSomeone(page, "Alex Chen");
  await expect(line(page, "Alex Chen")).toContainText("$60.00");
  await bar(page).click();
  await saved(page, "Split saved");

  // Back on the row: edited, so no longer "as the bank labeled it", and its shares are the split.
  await page.getByRole("main").getByRole("link", { name: "Back" }).click();
  await page.waitForURL(/\/activity\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Via Carota" })).toBeVisible();
  await expect(page.getByTestId("before-tab-note")).toHaveCount(0);
  await expect(page.locator("#shares")).toContainText("Alex Chen");
  await expect(page.locator("#shares")).toContainText("$60.00");
  // Each share opens its own sheet.
  await page.locator("#shares").getByRole("link", { name: "Alex Chen" }).click();
  await page.waitForURL(/\/share\//);
  await expect(page.getByRole("heading", { level: 1, name: "Alex Chen's share" })).toBeVisible();
});

test("money in opens the Link sheet from its row, and comes back to it linked", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}`);
  await page.getByRole("main").getByRole("link", { name: "Link", exact: true }).click();
  await page.waitForURL(/\/link/);
  await expect(page.getByRole("heading", { level: 1, name: "Link" })).toBeVisible();
  await page.getByRole("button", { name: /Alex Chen/ }).click();
  await expect(page.getByTestId("link-left")).toContainText("$70.00 left");
  await bar(page).click();
  await saved(page, "Linked");
  await page.getByRole("main").getByRole("link", { name: "Back" }).click();
  await page.waitForURL(/\/activity\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Alex Chen" })).toBeVisible();
  // The row's own screen, read through the app's store, shows the new links.
  await expect(page.getByRole("link", { name: "Los Tacos No. 1" })).toBeVisible();
});

test("C17 settling up says so: all square, $0.00, and what the payment covered; the count plays once", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  await page.getByRole("button", { name: /Alex Chen/ }).click();
  await bar(page).click();
  await saved(page, "Linked");

  await open(page, `/people/${december.people["alex"]}`);
  const square = page.getByTestId("all-square");
  await expect(square.getByRole("heading", { name: "All square with Alex" })).toBeVisible();
  // It counts down to $0.00 (under a second), from what this payment covered.
  await expect(square.locator('[data-slot="money"]')).toHaveText("$0.00");
  await expect(square.getByLabel("$80.00 owed, now $0.00")).toBeVisible();
  await expect(page.getByText("The $150.00 from Alex Chen on Venmo covered:")).toBeVisible();
  await expect(page.getByTestId("covered").getByRole("listitem")).toHaveText([/Starting balance\s*\$40\.00/, /Los Tacos No\. 1\s*\$40\.00/]);
  await expect(page.getByTestId("card-owes-you")).toContainText("$0.00");
  await expect(page.getByTestId("venmo-request")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "person-all-square");

  // Seen once: the next visit shows $0.00 straight away, with no animation.
  await page.reload();
  await expect(square.locator('[data-slot="money"]')).toHaveText("$0.00");
  await expect(square.locator(".animate-square-in")).toHaveCount(0);
  await page.getByRole("link", { name: "Undo or see history" }).click();
  await page.waitForURL(`/activity/${december.rows["venmo-alex-150"]}`);
});

test("C17 a balance closed by cash shows the plain card, not All square for an earlier payment", async ({ page, december }) => {
  // Alex's $40.00 Venmo pays his starting balance; his Los Tacos share is then paid in cash.
  await open(page, `/activity/${december.rows["venmo-alex-40"]}/link`);
  await page.getByRole("button", { name: /Alex Chen/ }).click();
  await bar(page).click();
  await saved(page, "Linked");
  await open(page, `/activity/${december.rows["dinner-tacos"]}/share/${december.people["alex"]}`);
  await page.getByRole("radio", { name: /Paid in cash/ }).click();
  await bar(page).click();
  await saved(page, "Marked paid in cash");

  await open(page, `/people/${december.people["alex"]}`);
  await expect(page.getByTestId("card-owes-you")).toContainText("$0.00");
  await expect(page.getByTestId("all-square")).toHaveCount(0);
  await expect(page.getByText("Alex is settled up")).toBeVisible();
});
