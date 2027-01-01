import type { Page } from "@playwright/test";

import { E2E_NOW } from "./clock";
import { expect, screenshot, test } from "./december";
import { addRows } from "./seed-accounts";

/**
 * T7 Home's Week, Month, Quarter and Year from this month land around today, and a period lists only its own
 * payments. Today is the screen tests' fixed one (e2e/clock.ts): 9pm New York on Thu, Dec 31, 2026, already Jan 1
 * in UTC, so this week is Sun Dec 27 to Sat Jan 2 and crosses the year. The other edges (Sunday midnight, a
 * month's last second, the clocks changing) and random clocks are T7's property test
 * (src/lib/server/screens/periods.test.ts). Made-up rows only.
 */

const DAY = 86_400_000;
const nyDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
const utc = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Today in New York, this week's Sunday and Saturday, last week's, and a day in last week. */
function thisWeek() {
  const today = nyDay(Date.parse(E2E_NOW));
  const sunday = utc(today) - new Date(utc(today)).getUTCDay() * DAY;
  return { today, from: iso(sunday), to: iso(sunday + 6 * DAY), lastFrom: iso(sunday - 7 * DAY), lastTo: iso(sunday - DAY), before: iso(sunday - 3 * DAY) };
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

// Each test walks two screens and takes its screenshots in Paper and Night: more than the default 30 seconds on a busy dev server.
test.describe.configure({ timeout: 60_000 });

const period = (page: Page, name: string) => page.getByRole("navigation", { name: "Period" }).getByRole("link", { name, exact: true });

test("T7 Week from this month is this week, and lists only this week's payments", async ({ page }, testInfo) => {
  const week = thisWeek();
  // 9pm on Dec 31 in New York is already Jan 1 in UTC: the week is still New York's, Sun Dec 27 to Sat Jan 2.
  expect(week).toMatchObject({ today: "2026-12-31", from: "2026-12-27", to: "2027-01-02" });
  // One payment today, one from last week: only today's is this week's.
  await addRows(page, [
    { account: "Chase Sapphire", amount: -1234, name: "Joe Coffee", date: week.today },
    { account: "Chase Sapphire", amount: -5678, name: "Old Bookshop", date: week.before },
  ]);
  await open(page, "/");
  await period(page, "Week").click();
  // This week: Sunday to Saturday around today, never the month's first week.
  await expect(page).toHaveURL(new RegExp(`[?&]p=week&from=${week.from}$`));
  await screenshot(page, testInfo, "t7-home-this-week");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "t7-home-this-week-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.getByRole("list", { name: "Recent rows" })).toContainText("Joe Coffee");
  await expect(page.getByRole("list", { name: "Recent rows" })).not.toContainText("Old Bookshop");

  // See all opens Activity on exactly this week: the chip says so, and the old payment isn't in it.
  await page.getByRole("link", { name: "See all" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${week.from}&to=${week.to}`));
  await expect(page.getByTestId("dates-chip")).toHaveText("This week");
  await expect(page.getByTestId("activity-row").filter({ hasText: "Joe Coffee" })).toHaveCount(1);
  await expect(page.getByTestId("activity-row").filter({ hasText: "Old Bookshop" })).toHaveCount(0);
  await screenshot(page, testInfo, "t7-activity-this-week");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "t7-activity-this-week-dark");
  await page.emulateMedia({ colorScheme: "light" });

  // From this week, Month is this month (plain Home), and Quarter then Month comes back to this month too.
  await open(page, `/?p=week&from=${week.from}`);
  await period(page, "Month").click();
  await expect(page).toHaveURL(/\/$/);
  await period(page, "Quarter").click();
  await expect(page).toHaveURL(/p=quarter/);
  await period(page, "Month").click();
  await expect(page).toHaveURL(/\/$/);
});

test("T7 changing Activity's dates never shows the last list's payments under the new heading while the new list comes", async ({ page }, testInfo) => {
  const week = thisWeek();
  await addRows(page, [
    { account: "Chase Sapphire", amount: -1234, name: "Joe Coffee", date: week.today },
    { account: "Chase Sapphire", amount: -5678, name: "Old Bookshop", date: week.before },
  ]);
  // Activity on last week, then This week.
  await open(page, `/activity?from=${week.lastFrom}&to=${week.lastTo}`);
  await expect(page.getByTestId("dates-chip")).toHaveText("Last week");
  const oldRow = page.getByTestId("activity-row").filter({ hasText: "Old Bookshop" });
  await expect(oldRow).toHaveCount(1);
  await page.getByTestId("dates-chip").click();
  const sheet = page.getByRole("dialog", { name: "Dates" });
  await sheet.getByRole("button", { name: "This week", exact: true }).click();
  const show = sheet.getByRole("button", { name: /^Show \d+ payments?$/ });
  await expect(show).toBeVisible();
  // Hold the server's answer for the new list, so the moment between asking and getting it can be looked at.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/activity**", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await held;
    await route.continue();
  });
  await show.click();
  // The heading names This week: the list says it's finding them, and neither the old payment nor the last list's total shows.
  await expect(page.getByTestId("activity-summary")).toHaveText("This week · Finding…");
  await expect(oldRow).toHaveCount(0);
  await expect(page.getByTestId("finding-rows").getByRole("status", { name: "Finding payments" })).toBeVisible();
  await expect(page.getByTestId("list-your-spend")).toHaveText("…");
  await screenshot(page, testInfo, "t7-activity-finding");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "t7-activity-finding-dark");
  await page.emulateMedia({ colorScheme: "light" });
  release();
  await expect(page.getByTestId("activity-summary")).toHaveText(/^This week · \d+ payments?/);
  await expect(page.getByTestId("activity-row").filter({ hasText: "Joe Coffee" })).toHaveCount(1);
  await expect(oldRow).toHaveCount(0);
});

test.describe("a list that can't be read", () => {
  // The aborted read is the point of the test.
  test.use({ expectedConsoleError: /Failed to load resource: net::ERR_FAILED/ });
  test("T7 a new list that can't be read says so, with Try again, never loading for good", async ({ page }, testInfo) => {
    const week = thisWeek();
    await addRows(page, [
      { account: "Chase Sapphire", amount: -1234, name: "Joe Coffee", date: week.today },
      { account: "Chase Sapphire", amount: -5678, name: "Old Bookshop", date: week.before },
    ]);
    await open(page, `/activity?from=${week.lastFrom}&to=${week.lastTo}`);
    await page.getByTestId("dates-chip").click();
    const sheet = page.getByRole("dialog", { name: "Dates" });
    await sheet.getByRole("button", { name: "This week", exact: true }).click();
    const show = sheet.getByRole("button", { name: /^Show \d+ payments?$/ });
    await expect(show).toBeVisible();
    // The server can't be reached for the new list.
    await page.route("**/activity**", (route) => (route.request().method() === "POST" && route.request().headers()["next-action"] ? route.abort() : route.continue()));
    await show.click();
    await expect(page.getByTestId("list-failed")).toContainText("Couldn't load these payments");
    await expect(page.getByTestId("activity-summary")).toHaveText("This week · Couldn't load");
    await expect(page.getByTestId("finding-rows")).toHaveCount(0);
    await expect(page.getByTestId("activity-row").filter({ hasText: "Old Bookshop" })).toHaveCount(0);
    await screenshot(page, testInfo, "t7-activity-failed");
    // Back online, Try again brings this week's payments.
    await page.unrouteAll();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("activity-row").filter({ hasText: "Joe Coffee" })).toHaveCount(1);
    await expect(page.getByTestId("activity-summary")).toHaveText(/^This week · \d+ payments?/);
  });
});
