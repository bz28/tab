import type { Locator, Page } from "@playwright/test";

import { expect, expectFitsWidth, isPhone, runDecember, screenshot, test } from "./december";

/**
 * Y8–Y10. Insights on a phone and a laptop: a fifth tab; every number on it opens Activity listing exactly the
 * payments that add up to it, under a line naming the number with the same amount and a count of payments that
 * matches; a category opens as its own screen on a phone and beside the table on a laptop.
 */
const DECEMBER = "/insights?p=month&from=2026-12-01";

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** "$2,340.15", "−$12.50" → integer cents. */
function centsOf(text: string): number {
  const match = /([−-])?\$([\d,]+)\.(\d{2})/.exec(text);
  if (!match) throw new Error(`not an amount: ${text}`);
  const value = Number(match[2]!.replace(/,/g, "")) * 100 + Number(match[3]);
  return match[1] ? -value : value;
}
const cents = async (l: Locator) => centsOf(await l.innerText());

/** Follows a link to Activity and checks the list is exactly that number: the line's amount, and `payments` when given. */
async function opensItsPayments(page: Page, link: Locator, amount: number, what: string, payments?: number) {
  const back = page.url();
  await link.click();
  await page.waitForURL((url) => url.pathname === "/activity");
  await expect(page.getByTestId("counted-heading"), what).toContainText(": ");
  expect(await cents(page.getByTestId("counted-amount")), what).toBe(amount);
  if (payments !== undefined) await expect(page.getByTestId("activity-summary"), what).toContainText(`${payments} ${payments === 1 ? "payment" : "payments"}`);
  await open(page, back);
}

test.beforeEach(async ({ workerEmail }) => {
  // Restaurants, Groceries and Bars under Food & drink: a category with subcategories to open.
  await runDecember(workerEmail, "--food-group");
});

test("Y8 Insights is a tab on both widths, and Home's By category opens it on the same month", async ({ page }) => {
  await open(page, "/?p=month&from=2026-12-01");
  await page.getByTestId("home-insights").click();
  await page.waitForURL((url) => url.pathname === "/insights");
  await expect(page.getByTestId("insights-period")).toHaveText("December 2026");
  const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(nav.getByRole("link", { name: "Insights" })).toHaveAttribute("aria-current", "page");
  // Month · Year, and ‹ › move by the period shown.
  await page.getByRole("link", { name: "Year" }).click();
  await expect(page.getByTestId("insights-period")).toHaveText("2026");
  await expect(page.getByTestId("insights-change")).toContainText("a month");
  // A category's part of the year is a percent, never "share" (one person's part of a payment, in Tab's words).
  await expect(page.locator("#by-category").locator("..").locator("..")).not.toContainText(/\bshare\b/i);
  await expect(page.locator("main")).toContainText("% of");
  await page.getByTestId("insights-previous").click();
  await expect(page.getByTestId("insights-period")).toHaveText("2025");
  await expectFitsWidth(page);
});

test("Y9 every number on Insights opens exactly its payments: your spend, the month before, each category, each place, each month", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await open(page, DECEMBER);
  await screenshot(page, testInfo, "insights-month");
  await expectFitsWidth(page);
  const total = await cents(page.getByTestId("insights-your-spend"));
  expect(total).toBeGreaterThan(0);
  await opensItsPayments(page, page.getByTestId("insights-your-spend"), total, "your spend");
  await opensItsPayments(page, page.getByTestId("insights-before").first(), await cents(page.getByTestId("insights-before").first()), "November");

  // The categories add up to your spend, and each opens its payments (on a laptop, straight from the table).
  const lines = isPhone(testInfo) ? page.getByTestId("insights-line") : page.getByTestId("insights-row");
  const amounts = isPhone(testInfo) ? lines.getByTestId("line-amount") : lines.getByTestId("row-now");
  const each = await Promise.all((await amounts.all()).map(cents));
  expect(each.reduce((a, b) => a + b, 0)).toBe(total);
  if (!isPhone(testInfo)) {
    for (let i = 0; i < each.length; i++) await opensItsPayments(page, amounts.nth(i), each[i]!, `row ${i}`);
  }

  // Top places: each one's payments.
  const places = page.getByTestId("place");
  const count = await places.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < Math.min(count, 3); i++) {
    const place = places.nth(i);
    const payments = Number(/(\d+) payments?/.exec(await place.innerText())?.[1]);
    await opensItsPayments(page, place.getByRole("link"), await cents(place.getByTestId("place-amount")), `place ${i}`, payments);
  }

  // The months as a list: December's amount is your spend, and opens the same payments.
  await page.getByText("Each month as a list").first().click();
  if (isPhone(testInfo)) {
    // On a touch screen a column is too narrow to tap, so it isn't a control; each month's name in the list is, 44px.
    expect(await page.getByTestId("month-bar").first().evaluate((el) => getComputedStyle(el.closest("ol") ?? el).pointerEvents)).toBe("none");
    for (const open of await page.getByTestId("month-open").all()) {
      const box = await open.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    await page.getByTestId("month-open").filter({ hasText: "Nov 2026" }).click();
    await expect(page.getByTestId("insights-period")).toHaveText("November 2026");
    await open(page, DECEMBER);
    await page.getByText("Each month as a list").first().click();
  }
  const decemberAmount = page.getByTestId("month-amount").last();
  expect(await cents(decemberAmount)).toBe(total);
  await opensItsPayments(page, decemberAmount, total, "December's bar");
});

test("Y10 a category opens (its own screen on a phone, beside the table on a laptop): its number, subcategories, places and See all add up and open their payments", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await open(page, DECEMBER);
  const food = isPhone(testInfo)
    ? page.getByTestId("insights-line").filter({ hasText: "Food & drink" }).getByRole("link")
    : page.getByTestId("insights-row").filter({ hasText: "Food & drink" }).getByRole("link").first();
  await food.click();
  await page.waitForURL(/c=/);
  const panel = page.getByTestId("insights-category");
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Food & drink");
  // A phone shows only the category; a laptop keeps the table beside it, the row picked out.
  if (isPhone(testInfo)) await expect(page.getByTestId("insights-line").first()).toBeHidden();
  else await expect(page.getByTestId("insights-row").filter({ hasText: "Food & drink" }).getByRole("link").first()).toHaveAttribute("aria-current", "true");
  // The key says which bar is which month.
  await expect(panel.getByTestId("compare-key")).toContainText("December");
  await expect(panel.getByTestId("compare-key")).toContainText("November");
  await screenshot(page, testInfo, "insights-category");
  await expectFitsWidth(page);

  const amount = await cents(panel.getByTestId("category-your-spend"));
  const subs = await Promise.all((await panel.getByTestId("insights-sub").getByTestId("line-amount").all()).map(cents));
  expect(subs.length).toBeGreaterThan(1);
  expect(subs.reduce((a, b) => a + b, 0)).toBe(amount);
  // Each subcategory opens its own page with the same number; "Other" (Food & drink's own payments) opens them in Activity.
  const back = page.url();
  for (let i = 0; i < subs.length; i++) {
    const sub = panel.getByTestId("insights-sub").nth(i);
    if ((await sub.getAttribute("data-line")) === "Other") {
      await opensItsPayments(page, sub.getByRole("link"), subs[i]!, "Other");
      continue;
    }
    await sub.getByRole("link").click();
    await expect(panel.getByRole("heading", { level: 1 })).not.toHaveText("Food & drink");
    expect(await cents(panel.getByTestId("category-your-spend")), `sub ${i}`).toBe(subs[i]);
    await opensItsPayments(page, panel.getByTestId("category-your-spend"), subs[i]!, `sub ${i}'s page`);
    await open(page, back);
  }
  const place = panel.getByTestId("category-place").first();
  await opensItsPayments(page, place.getByRole("link"), await cents(place.getByTestId("place-amount")), "the category's top place");

  const seeAll = panel.getByTestId("category-see-all");
  const payments = Number(/See all (\d+) payments?/.exec(await seeAll.innerText())?.[1]);
  expect(centsOf(await seeAll.innerText())).toBe(amount);
  await seeAll.click();
  await page.waitForURL((url) => url.pathname === "/activity");
  await expect(page.getByTestId("counted-heading")).toContainText("Food & drink in December 2026:");
  expect(await cents(page.getByTestId("counted-amount"))).toBe(amount);
  await expect(page.getByTestId("activity-summary")).toContainText(`${payments} payments`);
  await screenshot(page, testInfo, "insights-category-payments", { fullPage: false });
  // The category's chip is in view as the list opens (never scrolled off on a phone), and takes the filter off.
  const chip = page.getByRole("button", { name: "Food & drink: take this filter off" });
  await expect(chip).toBeInViewport({ ratio: 1 });
  await chip.click();
  await expect(page.getByTestId("counted-heading")).not.toContainText("Food & drink");
  // A category with one payment reads "See the 1 payment", never "1 payments".
  await open(page, DECEMBER);
  const fees = isPhone(testInfo)
    ? page.getByTestId("insights-line").filter({ hasText: "Fees" }).getByRole("link")
    : page.getByTestId("insights-row").filter({ hasText: "Fees" }).getByRole("link").first();
  await fees.click();
  await page.waitForURL(/c=/);
  await expect(page.getByTestId("category-your-spend")).toHaveAttribute("aria-label", /See the 1 payment$/);

});

test("Y12 finding and changing a category from Insights: Food & drink, then Rename (2 taps); Edit categories opens Categories and comes back", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await open(page, DECEMBER);
  // Tap 1: the category. Tap 2: Rename, with its name ready to type.
  const food = isPhone(testInfo)
    ? page.getByTestId("insights-line").filter({ hasText: "Food & drink" }).getByRole("link")
    : page.getByTestId("insights-row").filter({ hasText: "Food & drink" }).getByRole("link").first();
  await food.click();
  await page.waitForURL(/c=/);
  await page.getByTestId("category-rename").click();
  const sheet = page.getByRole("dialog", { name: "Food & drink" });
  await expect(sheet.getByLabel("Name")).toBeFocused();
  await screenshot(page, testInfo, "insights-rename", { fullPage: false });
  await sheet.getByLabel("Name").fill("Food");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("insights-category").getByRole("heading", { level: 1 })).toHaveText("Food");
  // Merge and Archive open the same sheet on its Merge or archive part.
  await page.getByTestId("category-archive").click();
  await expect(page.getByRole("dialog", { name: "Food" }).getByRole("button", { name: /^Archive Food/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // A subcategory row opens its own page, with its way back to Food.
  await page.getByTestId("insights-sub").filter({ hasText: "Restaurants" }).getByRole("link").click();
  await expect(page.getByTestId("insights-category").getByRole("heading", { level: 1 })).toHaveText("Restaurants");
  await expect(page.getByTestId("insights-category").getByRole("link", { name: "Food", exact: true }).filter({ visible: true })).toHaveCount(1);

  // Every category at once: Edit categories, and back to Insights.
  await open(page, DECEMBER);
  await page.getByTestId("insights-edit-categories").click();
  await page.waitForURL((url) => url.pathname === "/accounts/categories");
  await page.locator("main header").getByRole("link", { name: "Insights" }).click();
  await page.waitForURL((url) => url.pathname === "/insights");
  await expect(page.getByTestId("insights-period")).toHaveText("December 2026");
  if (!isPhone(testInfo)) {
    // The laptop's sidebar leads there too, current there instead of Accounts.
    const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await nav.getByRole("link", { name: "Categories" }).click();
    await page.waitForURL((url) => url.pathname === "/accounts/categories");
    await expect(nav.getByRole("link", { name: "Categories" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Accounts" })).not.toHaveAttribute("aria-current", "page");
    // Its way back names where you came from, not Accounts.
    await page.locator("main header").getByRole("link", { name: "Insights" }).click();
    await page.waitForURL((url) => url.pathname === "/insights");
  }
});

test("Y17 the chart's words fit the pointer: a touch screen is told to tap a month in the list, only a mouse to click", async ({ page }, testInfo) => {
  await open(page, DECEMBER);
  const words = page.getByTestId("average-words");
  if (isPhone(testInfo)) {
    await expect(words.getByText("Tap a month in Each month as a list to open it.")).toBeVisible();
    await expect(words.getByText("Click a month to open it.")).toBeHidden();
  } else {
    await expect(words.getByText("Click a month to open it.")).toBeVisible();
    await expect(words.getByText(/^Tap a month/)).toBeHidden();
  }
  // December's chart is the twelve months up to it (Y16): January to December 2026 here, named beside the heading.
  await expect(page.locator("#month-by-month").locator("..")).toContainText("2026");
  await expect(page.getByTestId("month-bar")).toHaveCount(12);
  await expect(page.getByTestId("month-bar").last()).toHaveAttribute("data-month", "2026-12");
});
