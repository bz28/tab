import type { Page } from "@playwright/test";

import { E2E_TODAY } from "./clock";
import { expect, isPhone, screenshot, test } from "./december";
import { putInSplit } from "./fixtures";
import { addRows } from "./seed-accounts";

/**
 * Activity you can find things in (T1–T6): every date says its year when it isn't this one, quick date
 * ranges, a header that names what's listed, split rows that say who, month headers you can jump between,
 * and a laptop table with the row beside it. Made-up rows only.
 */

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const rows = (page: Page) => page.getByTestId("activity-row");
const row = (page: Page, id: string | undefined) => page.locator(`[data-row-id="${id}"]`);

/** Today in New York, as the app reads it (`YYYY-MM-DD`): the screen tests' fixed day (e2e/clock.ts). */
const today = () => E2E_TODAY;

/**
 * Every time `day` ("Jan 14") is written on the page, it's followed by its year: a date from another year
 * never reads like this year's. And it's written at least once, so the sweep saw it.
 */
async function expectYearEverywhere(page: Page, day: string, year: string) {
  const text = await page.locator("body").innerText();
  const all = text.match(new RegExp(`${day}\\b`, "gi")) ?? [];
  expect(all.length, `"${day}" on ${page.url()}`).toBeGreaterThan(0);
  expect(text.match(new RegExp(`${day}\\b(?!, ${year})`, "gi")) ?? [], `"${day}" without ", ${year}" on ${page.url()}`).toEqual([]);
}

test("T1 a payment from 2025 says 2025 on every screen it shows on: Activity, its row, the panel, Split, a person, Home, a payback card", async ({ page, december }, testInfo) => {
  await addRows(page, [{ account: "Chase Sapphire", amount: -4800, name: "Ippudo", date: "2025-01-14" }]);
  await open(page, "/activity?q=ippudo");
  const ippudo = rows(page).first();
  const id = await ippudo.getAttribute("data-row-id");
  await expectYearEverywhere(page, "Jan 14", "2025");
  // The header's range too: a list from one other year names it.
  await expect(page.getByTestId("activity-summary")).toHaveText("“ippudo” · 1 payment · Jan 14, 2025");
  await screenshot(page, testInfo, "T1-activity-2025");

  // Split it with Alex: his share is dated 2025 wherever it's listed.
  await open(page, `/activity/${id}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  await putInSplit(page, "Alex Chen");
  await page.getByRole("button", { name: /^Save( split)?$/ }).click();
  await page.getByRole("status").filter({ hasText: "Split saved" }).waitFor();

  for (const path of [`/activity/${id}`, `/people/${december.people["alex"]}`, "/"]) {
    await open(page, path);
    await expectYearEverywhere(page, "Jan 14", "2025");
  }
  // Alex's $150 Venmo, as a card in To review: his open shares, the 2025 one with its year.
  await open(page, `/review?row=${december.rows["venmo-alex-150"]}`);
  await expect(page.getByTestId("card-slot")).toBeVisible();
  await expectYearEverywhere(page, "Jan 14", "2025");
  await screenshot(page, testInfo, "T1-payback-card-2025");
});

test("T2 Dates: This week, Last month and the rest are one tap, named on the chip and in the header", async ({ page }, testInfo) => {
  await open(page, "/activity");
  await expect(page.getByTestId("dates-chip")).toHaveText("Any time");
  await page.getByTestId("dates-chip").click();
  const sheet = page.getByRole("dialog", { name: "Dates" });
  for (const name of ["Any time", "This week", "Last week", "Last 30 days", "This month", "Last month", "This year", "Last year"]) await expect(sheet.getByRole("button", { name, exact: true })).toBeVisible();
  await screenshot(page, testInfo, "T2-dates-sheet");
  await sheet.getByRole("button", { name: "This month", exact: true }).click();
  await sheet.getByRole("button", { name: /^Show \d+ payments?$/ }).click();
  await expect(page.getByTestId("dates-chip")).toHaveText("This month");
  await expect(page.getByTestId("activity-summary")).toHaveText(/^This month · \d+ payments?/);
  // The address holds exactly this month, so Back and a shared link land on it.
  const [y, m] = today().split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  await expect(page).toHaveURL(new RegExp(`from=${y}-${String(m).padStart(2, "0")}-01&to=${y}-${String(m).padStart(2, "0")}-${last}`));
  // One tap takes it off.
  await page.getByRole("button", { name: "This month: take this filter off" }).click();
  await expect(page.getByTestId("dates-chip")).toHaveText("Any time");
  await expect(page.getByTestId("activity-summary")).toHaveText(/^All payments · /);

  // Filters offers the same ranges.
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("dialog", { name: "Filters" }).getByRole("button", { name: "Last week", exact: true }).click();
  await page.getByRole("dialog", { name: "Filters" }).getByRole("button", { name: /^Show \d+ payments?$/ }).click();
  await expect(page.getByTestId("dates-chip")).toHaveText("Last week");

  // Home's period control has Week, the same week.
  await open(page, "/");
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Week" }).click();
  await expect(page).toHaveURL(/p=week/);
  await expect(page.getByTestId("period")).toHaveText(/^[A-Z][a-z]{2} \d+(, \d{4})? – [A-Z][a-z]{2} \d+, \d{4}$/);
});

test("T3 the header names what's shown: the search, then how many and when", async ({ page }) => {
  await open(page, "/activity");
  await expect(page.getByTestId("activity-summary")).toHaveText(/^All payments · \d+ payments · Nov \d+, 2026 – Jan \d+, 2027$/);
  await page.getByRole("searchbox", { name: "Search payments" }).fill("whole foods");
  await expect(page.getByTestId("activity-summary")).toHaveText(/^“whole foods” · 2 payments · Nov 20 – Dec 8(, 2026)?$/);
  await page.getByRole("button", { name: "Not linked", exact: true }).click();
  await expect(page.getByTestId("activity-summary")).toHaveText("“whole foods” · Not linked · 0 payments");
});

test("T4 split rows say who they're split with, and a person filter shows their share", async ({ page, december }) => {
  await open(page, "/activity");
  const tickets = row(page, december.rows["tickets"]);
  if (isPhone(test.info())) await expect(tickets.getByTestId("row-people")).toHaveText("with Alex, Sam");
  else await expect(tickets.getByTestId("row-people-column")).toHaveText("Alex, Sam");
  await open(page, `/activity?person=${december.people["alex"]}`);
  await expect(row(page, december.rows["tickets"]).getByTestId("person-share")).toHaveText("Alex's share $70.00");
});

test("T5 months: a sticky header with what the month adds up to, the same as Home's; tap it to jump to another month", async ({ page }, testInfo) => {
  await open(page, "/?p=month&from=2026-12-01");
  const homeSpend = (await page.getByTestId("your-spend").innerText()).replace(/\s+/g, "");
  // A year of older payments, one a month, so November has months under it to scroll past.
  await addRows(page, Array.from({ length: 12 }, (_, i) => ({ account: "Chase Sapphire", amount: -1250, name: "Blue Bottle", date: `2025-${String(i + 1).padStart(2, "0")}-15` })));
  await open(page, "/activity");
  await expect(page.getByTestId("month-header").first()).toHaveText("January 2027");
  await expect(page.getByTestId("month-header")).toHaveCount(15);
  const december = page.locator('[data-testid="month"][data-month="2026-12"]');
  await expect(december.getByTestId("month-total")).toContainText(homeSpend);

  await page.getByTestId("month-header").first().click();
  const picker = page.getByRole("dialog", { name: "Jump to a month" });
  await expect(picker.getByRole("button", { name: /^November 2026, \d+ payments$/ })).toBeVisible();
  await screenshot(page, testInfo, "T5-month-picker");
  await picker.getByRole("button", { name: /^November 2026/ }).click();
  await expect(picker).toHaveCount(0);
  const november = page.locator('[data-testid="month"][data-month="2026-11"]').getByTestId("month-header");
  await expect(november).toBeFocused();
  await expect.poll(async () => (await november.boundingBox())?.y ?? 999).toBeLessThan(80);
  await screenshot(page, testInfo, "T5-jumped-to-november", { fullPage: false });
});

test("T6 on a laptop, a table: a click shows the whole row beside the list, Open its own screen; a phone opens it", async ({ page, december }, testInfo) => {
  await open(page, "/activity");
  const tickets = row(page, december.rows["tickets"]);
  await tickets.getByRole("link").click();
  if (isPhone(testInfo)) {
    await expect(page.getByRole("heading", { level: 1, name: "Ticketmaster" })).toBeVisible();
    return;
  }
  const panel = page.getByTestId("row-panel");
  await expect(panel.getByRole("heading", { level: 2, name: "Ticketmaster" })).toBeVisible();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(tickets).toHaveAttribute("data-selected", "true");
  // The whole row, editable beside the list: its type, category and history.
  await expect(panel.getByRole("radiogroup", { name: "Type" })).toBeVisible();
  await screenshot(page, testInfo, "T6-laptop-table", { fullPage: false });
  await panel.getByRole("link", { name: "Open" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ticketmaster" })).toBeVisible();
});

test("T6 beside the list, an edit that takes the row out of the list still says Saved, with Undo that brings it back; its sheets go back to the list", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  await open(page, "/activity?category=none");
  const first = rows(page).first();
  const id = (await first.getAttribute("data-row-id")) ?? undefined;
  await first.getByRole("link").click();
  const panel = page.getByTestId("row-panel");
  // Split opened from the panel comes back to this list, not the row's own screen.
  await expect(panel.getByRole("link", { name: "Split" })).toHaveAttribute("href", /back=%2Factivity%3Fcategory%3Dnone$/);
  // A category takes it out of "No category": it stays beside the list, saying so, with Undo.
  await panel.getByRole("button", { name: /^Category: No category/ }).click();
  await page.getByRole("option", { name: "Bars" }).click();
  await expect(row(page, id)).toHaveCount(0);
  const notice = page.getByTestId("row-notice");
  await expect(notice).toContainText("Saved");
  await expect(panel.getByRole("button", { name: /^Category: Bars/ })).toBeVisible();
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, id)).toBeVisible();
});

test("T5 a list that never adds to your spend (transfers) shows no month totals, never $0.00 on every month", async ({ page }) => {
  await open(page, "/activity?type=Transfer");
  await expect(page.getByTestId("month-header").first()).toBeVisible();
  await expect(page.getByTestId("month-total")).toHaveCount(0);
  await open(page, "/activity");
  await expect(page.getByTestId("month-total").first()).toBeVisible();
});

test("T6 beside the list, changing a payment you added follows it to its next version, saying Saved with Undo", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  await open(page, "/activity");
  await page.getByTestId("add-row").click();
  const add = page.getByRole("dialog", { name: "Add a payment" });
  await add.getByLabel("Amount").fill("60");
  await add.getByLabel("Date").fill("2026-12-12");
  await add.getByLabel("What it was").fill("Dinner at Lupa");
  await add.getByRole("button", { name: "Add it" }).click();
  await page.waitForURL(/\/activity\/[0-9a-f-]{36}$/);

  await open(page, "/activity?q=lupa");
  await rows(page).first().getByRole("link").click();
  const panel = page.getByTestId("row-panel");
  await expect(panel.getByRole("heading", { level: 2, name: "Dinner at Lupa" })).toBeVisible();
  await panel.getByRole("button", { name: "Change", exact: true }).click();
  const change = page.getByRole("dialog", { name: "Change this payment" });
  await change.getByLabel("Amount").fill("66");
  await change.getByRole("button", { name: "Save" }).click();
  // The list stays; the panel is on the new version, and says so.
  await expect(page).toHaveURL(/\/activity\?q=lupa$/);
  await expect(panel.getByRole("heading", { level: 2, name: "Dinner at Lupa" })).toBeVisible();
  await expect(panel).toContainText("−$66.00");
  const notice = page.getByTestId("row-notice");
  await expect(notice).toContainText("Saved");
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(panel).toContainText("−$60.00");
});

test("T6 the row first shown beside the list stays there when an edit takes it out of the list, and an edit in the panel keeps focus in the panel", async ({ page, december }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  // Nothing clicked: the first row is beside the list; an edit makes it yours, so it stays.
  await open(page, "/activity?category=none");
  const id = (await rows(page).first().getAttribute("data-row-id")) ?? undefined;
  const panel = page.getByTestId("row-panel");
  await panel.getByRole("button", { name: /^Category: No category/ }).click();
  await page.getByRole("option", { name: "Bars" }).click();
  await expect(row(page, id)).toHaveCount(0);
  await expect(page.getByTestId("row-notice")).toContainText("Saved");
  await expect(panel.getByRole("button", { name: /^Category: Bars/ })).toBeVisible();

  // An edit that keeps the row in the list leaves focus where you are, in the panel.
  await open(page, "/activity");
  await row(page, december.rows["venmo-alex-150"]).getByRole("link").click();
  const income = panel.getByRole("radio", { name: "Income" });
  await income.click();
  await expect(page.getByTestId("row-notice")).toContainText("Saved");
  await expect(income).toBeFocused();
});

test("T6 Change on the payment you added shown first beside the list, with nothing clicked: it follows the change, saying Saved with Undo", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  await open(page, "/activity");
  await page.getByTestId("add-row").click();
  const add = page.getByRole("dialog", { name: "Add a payment" });
  await add.getByLabel("Amount").fill("60");
  await add.getByLabel("Date").fill("2026-12-12");
  await add.getByLabel("What it was").fill("Dinner at Lupa");
  await add.getByRole("button", { name: "Add it" }).click();
  await page.waitForURL(/\/activity\/[0-9a-f-]{36}$/);

  await open(page, "/activity?q=lupa");
  const panel = page.getByTestId("row-panel");
  await panel.getByRole("button", { name: "Change", exact: true }).click();
  const change = page.getByRole("dialog", { name: "Change this payment" });
  await change.getByLabel("Amount").fill("66");
  await change.getByRole("button", { name: "Save" }).click();
  await expect(panel).toContainText("−$66.00");
  const notice = page.getByTestId("row-notice");
  await expect(notice).toContainText("Saved");
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(panel).toContainText("−$60.00");
});

test("T6 K at the top of the list moves nothing, and later changes to the list never pull focus out of the panel", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  await open(page, "/activity?view=left");
  await page.keyboard.press("j");
  await page.keyboard.press("k");
  const first = rows(page).first();
  const id = (await first.getAttribute("data-row-id")) ?? undefined;
  await expect(first.getByRole("link")).toBeFocused();
  // Income takes it out of Not linked; Undo brings it back to the top, and focus stays in the panel.
  const panel = page.getByTestId("row-panel");
  await panel.getByRole("radio", { name: "Income" }).click();
  await expect(row(page, id)).toHaveCount(0);
  await page.getByTestId("row-notice").getByRole("button", { name: "Undo" }).click();
  await expect(row(page, id)).toBeVisible();
  await expect(row(page, id).getByRole("link")).not.toBeFocused();
});

test("T6 J or K on a list an edit just emptied moves nothing: the row beside it and its Undo stay", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  await addRows(page, [{ account: "Venmo", amount: 1234, name: "Riley Quinn", date: "2026-12-29" }]);
  await open(page, "/activity?view=left&q=riley");
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().getByRole("link").click();
  const panel = page.getByTestId("row-panel");
  await panel.getByRole("radio", { name: "Income" }).click();
  await expect(rows(page)).toHaveCount(0);
  const notice = page.getByTestId("row-notice");
  await expect(notice).toContainText("Saved");
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("j");
  await page.keyboard.press("k");
  await expect(panel.getByRole("heading", { level: 2, name: "Riley Quinn" })).toBeVisible();
  await expect(notice.getByRole("button", { name: "Undo" })).toBeVisible();
});

test("T6 K with nothing above a row an edit just took out of the list, or J with nothing below, moves nothing", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  await open(page, "/activity?view=left");
  await expect.poll(() => rows(page).count()).toBeGreaterThan(2);
  const panel = page.getByTestId("row-panel");
  const notice = page.getByTestId("row-notice");
  for (const [which, key] of [["first", "k"], ["last", "j"]] as const) {
    const picked = which === "first" ? rows(page).first() : rows(page).last();
    const id = (await picked.getAttribute("data-row-id")) ?? undefined;
    await picked.getByRole("link").click();
    await panel.getByRole("radio", { name: "Income" }).click();
    await expect(row(page, id)).toHaveCount(0);
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press(key);
    // Still the row you edited: its Open goes to its own screen.
    await expect(panel.getByRole("link", { name: "Open" })).toHaveAttribute("href", new RegExp(`/activity/${id}\\?`));
    await expect(notice.getByRole("button", { name: "Undo" })).toBeVisible();
    await notice.getByRole("button", { name: "Undo" }).click();
    await expect(row(page, id)).toBeVisible();
  }
});

test("T6 J after deleting a payment you added beside the list picks the row that was below it", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "the panel beside the list is a laptop's");
  for (const [day, name] of [["2026-12-10", "Lupa one"], ["2026-12-11", "Lupa two"], ["2026-12-12", "Lupa three"]] as const) {
    await open(page, "/activity");
    await page.getByTestId("add-row").click();
    const add = page.getByRole("dialog", { name: "Add a payment" });
    await add.getByLabel("Amount").fill("20");
    await add.getByLabel("Date").fill(day);
    await add.getByLabel("What it was").fill(name);
    await add.getByRole("button", { name: "Add it" }).click();
    await page.waitForURL(/\/activity\/[0-9a-f-]{36}$/);
  }
  await open(page, "/activity?q=lupa");
  await expect(rows(page)).toHaveCount(3);
  const below = (await rows(page).nth(2).getAttribute("data-row-id")) ?? "";
  await rows(page).nth(1).getByRole("link").click();
  const panel = page.getByTestId("row-panel");
  await panel.getByRole("button", { name: "Delete" }).click();
  await panel.getByRole("button", { name: "Delete it" }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("j");
  await expect(panel.getByRole("link", { name: "Open" })).toHaveAttribute("href", new RegExp(`/activity/${below}\\?`));
});
