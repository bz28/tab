import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, isPhone, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * Activity at real size (T10–T18): the laptop table takes the width it has, a list names an account by its bank and
 * last four, says what a row is once, puts the category first on a phone, and its chips are never cut or scrolled.
 * Filters have status, amount and order. Each test starts on a fresh made-up December.
 */

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
const row = (page: Page, id: string | undefined) => page.locator(`[data-row-id="${id}"]`);

/** Texts inside the list that are cut with "…" (wider than their box), among those on screen. */
const cutTexts = (page: Page, selector: string) =>
  page.evaluate(
    (sel) =>
      Array.from(document.querySelectorAll<HTMLElement>(sel))
        .filter((el) => el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent?.trim() ?? ""),
    selector,
  );

test("T13 T19 at 1440px the table takes the width beside the panel: an Account column, and nothing that fits is cut, Amex included", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "the table is a laptop's");
  // December with a second bank whose name is long: American Express.
  const amex = JSON.parse((await runDecember(workerEmail, "--amex")).stdout) as DecemberIds;
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/activity");
  const list = page.getByRole("list", { name: "Rows" });
  const panel = page.getByTestId("row-panel");
  await expect(panel).toBeVisible();
  const [listBox, panelBox] = [await list.boundingBox(), await panel.boundingBox()];
  // No cap leaves a gap: the table runs to within a gutter of the panel.
  expect((panelBox?.x ?? 0) - ((listBox?.x ?? 0) + (listBox?.width ?? 0))).toBeLessThanOrEqual(32);
  expect(listBox?.width ?? 0).toBeGreaterThan(760);
  // The Account column is there, with short names; the account, category and people columns never cut what fits.
  await expect(row(page, amex.rows["tickets"]).getByTestId("row-account-column")).toHaveText("Chase ··4821");
  await expect(row(page, amex.rows["venmo-jordan-gift"]).getByTestId("row-account-column")).toHaveText("Venmo");
  // T19: a bank with a long name (American Express) by the name people call it, whole.
  await expect(row(page, amex.rows["amex-don-angie"]).getByTestId("row-account-column")).toHaveText("Amex ··1008");
  expect(await cutTexts(page, '[data-testid="row-account-column"], [data-testid="row-kind-column"] .truncate, [data-testid="row-people-column"]')).toEqual([]);
  await screenshot(page, testInfo, "T13-activity-1440", { fullPage: false });
});

test("T13 the Account column follows the table's own width: a narrower window leaves it to the panel", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the table is a laptop's");
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/activity");
  await expect(page.getByTestId("row-account-column").first()).toBeHidden();
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(page.getByTestId("row-account-column").first()).toBeVisible();
});

test("T12 on a phone, what it is comes first and stays whole; the account gives way", async ({ page, december }, testInfo) => {
  test.skip(!isPhone(testInfo), "a phone's line under the name");
  await open(page, "/activity");
  const tickets = row(page, december.rows["tickets"]).getByTestId("row-facts");
  // Category, then account, then who it's split with.
  await expect(tickets.locator(":scope > [data-testid]")).toHaveText(["Entertainment", "Chase ··4821", /^with /]);
  await expect(row(page, december.rows["venmo-transfer-out"]).getByTestId("row-facts")).toHaveText(/^Transfer\s*·\s*Venmo$/);
  // No category is ever cut, on any row.
  expect(await cutTexts(page, '[data-testid="row-kind"] .truncate')).toEqual([]);
  await expectFitsWidth(page);
});

test("T11 a list says what a row is once: Income filed under Income is just Income", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-jordan-gift"]}`);
  await expect(page.getByRole("radio", { name: "Income" })).toHaveAttribute("aria-checked", "true");
  await open(page, "/activity");
  const gift = row(page, december.rows["venmo-jordan-gift"]);
  const kind = isPhone(test.info()) ? gift.getByTestId("row-kind") : gift.getByTestId("row-kind-column");
  await expect(kind).toHaveText("Income · Gifts");
  // File it under Income: the list says Income once.
  await open(page, `/activity/${december.rows["venmo-jordan-gift"]}`);
  await page.getByRole("button", { name: /^Category: Gifts/ }).click();
  await page.getByRole("option", { name: "Income", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Category: Income/ })).toBeVisible();
  await open(page, "/activity");
  await expect(kind).toHaveText("Income");
  // A transfer's type word isn't repeated by a badge.
  await expect(row(page, december.rows["venmo-transfer-out"]).locator('[data-slot="row-badge"]', { hasText: "transfer" })).toHaveCount(0);
});

test("T18 the chips are never cut or scrolled: they wrap, and at night the browser's own parts are dark", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page, "/activity?atLeast=3000&sort=amount&view=split");
  const chips = page.getByTestId("chip-row");
  await expect(chips.getByRole("button", { name: "Not linked", exact: true })).toBeVisible();
  // Nothing overflows the row, so there's no scrollbar and no chip past the edge.
  const overflow = await chips.evaluate((el) => ({ scroll: el.scrollWidth - el.clientWidth, right: Math.max(...Array.from(el.children).map((c) => c.getBoundingClientRect().right)) - el.getBoundingClientRect().right }));
  expect(overflow.scroll).toBeLessThanOrEqual(0);
  expect(overflow.right).toBeLessThanOrEqual(0.5);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "T18-chips-dark", { fullPage: false });
});

test("T15 the quick chips: To review and Split, one tap each; the same status is in Filters", async ({ page, december }) => {
  await open(page, "/activity");
  await page.getByTestId("chip-row").getByRole("button", { name: "Split", exact: true }).click();
  await expect(page).toHaveURL(/view=split/);
  await expect(row(page, december.rows["tickets"])).toBeVisible();
  await expect(row(page, december.rows["venmo-transfer-out"])).toHaveCount(0);
  await expect(page.getByTestId("activity-summary")).toHaveText(/^Split · \d+ payments?/);
  await page.getByTestId("chip-row").getByRole("button", { name: "To review", exact: true }).click();
  await expect(page).toHaveURL(/view=review/);
  // Sam's Venmo from Jan 2 waits in To review; a row from before it was reviewed doesn't.
  await expect(row(page, december.rows["venmo-sam-jan2"])).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await expect(sheet.getByRole("group", { name: "Status" }).getByRole("button", { name: "To review" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("group", { name: "Status" }).getByRole("button", { name: "Any" }).click();
  await sheet.getByRole("button", { name: /^Show [\d,]+ payments?$/ }).click();
  await expect(page).not.toHaveURL(/view=/);
});

test("T14 T16 an amount and the order are yours to pick in Filters: at least $100.00, biggest first", async ({ page, december }, testInfo) => {
  await open(page, "/activity");
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  // An amount that isn't one says so once you try; the button is never disabled.
  await sheet.getByLabel("At least this amount").fill("abc");
  const show = sheet.getByRole("button", { name: /^Show( [\d,]+)? payments?$/ });
  await expect(show).toBeEnabled();
  await show.click();
  await expect(sheet.getByRole("alert")).toHaveText("Type an amount, like 25.00, or leave it empty for any amount.");
  await sheet.getByLabel("At least this amount").fill("100");
  await sheet.getByRole("group", { name: "Order" }).getByRole("button", { name: "Biggest first" }).click();
  await expect(show).toHaveText(/^Show \d+ payments$/);
  await show.click();
  await expect(page).toHaveURL(/atLeast=10000/);
  await expect(page).toHaveURL(/sort=amount/);
  // Each is a chip that takes it off; the header names the amount, not the order.
  await expect(page.getByRole("button", { name: "At least $100.00: take this filter off" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Biggest first: take this filter off" })).toBeVisible();
  await expect(page.getByTestId("activity-summary")).toHaveText(/^At least \$100\.00 · \d+ payments/);
  // Biggest first, with no months: the $1,500.00 card payment leads, and each row says its day.
  await expect(page.getByTestId("month-header")).toHaveCount(0);
  const first = page.getByTestId("activity-row").first();
  await expect(first).toHaveAttribute("data-row-id", new RegExp(`^(${december.rows["card-payment-in"]}|${december.rows["card-payment-out"]})$`));
  if (isPhone(testInfo)) await expect(first.getByTestId("row-facts-date")).toHaveText("Dec 22");
  else await expect(first.getByTestId("row-date")).toHaveText("Dec 22");
  await expect(row(page, december.rows["whole-foods"])).toHaveCount(0);
  await screenshot(page, testInfo, "T16-biggest-first", { fullPage: false });
  // One tap puts the list back in date order, keeping the amount.
  await page.getByRole("button", { name: "Biggest first: take this filter off" }).click();
  await expect(page.getByTestId("month-header").first()).toBeVisible();
  await expect(page).toHaveURL(/atLeast=10000/);
  // Exactly: either way the money went.
  await open(page, "/activity?exactly=8640");
  await expect(page.getByTestId("activity-row")).toHaveCount(2);
});

test("T14 Filters' Clear takes off what the sheet shows, and keeps a Home number's own rows and the order", async ({ page }) => {
  await open(page, "/activity?counts=yourSpend&view=split&exactly=8640&sort=amount");
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await expect(sheet.getByLabel("Exactly this amount")).toHaveValue("86.40");
  await sheet.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(sheet.getByLabel("At least this amount")).toHaveValue("");
  await sheet.getByRole("button", { name: /^Show [\d,]+ payments?$/ }).click();
  await expect(page).toHaveURL(/counts=yourSpend/);
  await expect(page).toHaveURL(/sort=amount/);
  await expect(page).not.toHaveURL(/view=|exactly=/);
});

test("T19 on a phone, an Amex row names its bank short, after what it is", async ({ page, workerEmail }, testInfo) => {
  test.skip(!isPhone(testInfo), "a phone's line under the name");
  const amex = JSON.parse((await runDecember(workerEmail, "--amex")).stdout) as { rows: Record<string, string> };
  await open(page, "/activity");
  await expect(row(page, amex.rows["amex-don-angie"]).getByTestId("row-facts").locator(":scope > [data-testid]")).toHaveText(["Restaurants", "Amex ··1008"]);
  expect(await cutTexts(page, '[data-testid="row-kind"] .truncate')).toEqual([]);
});
