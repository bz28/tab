import type { Locator, Page } from "@playwright/test";

import { expect, expectFitsWidth, screenshot, test } from "./december";

/**
 * P. Home's numbers each open exactly what they add up, with a line saying
 * which number it is; Other opens the categories it groups; and everyone who
 * owes you has Remind once their Venmo username is saved, with one line under
 * the list for the rest, which sets it through the one write path, with Undo.
 */
const DECEMBER = "/?p=month&from=2026-12-01";

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** "$2,340.15", "−$12.50" → integer cents. */
async function cents(locator: Locator): Promise<number> {
  const text = (await locator.innerText()).trim();
  const match = /^([−-])?\$([\d,]+)(?:\.(\d{2}))?$/.exec(text);
  if (!match) throw new Error(`not an amount: ${text}`);
  const value = Number(match[2]!.replace(/,/g, "")) * 100 + Number(match[3] ?? 0);
  return match[1] ? -value : value;
}

test("P37 your spend, total paid, paid for others, pending and Other each open their rows, under a line with the same amount", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await open(page, DECEMBER);
  const numbers = [
    { link: page.getByTestId("your-spend"), title: "Your spend in December 2026" },
    { link: page.getByTestId("total-paid"), title: "Total paid in December 2026" },
    { link: page.getByTestId("paid-for-others"), title: "Paid for others in December 2026" },
    { link: page.getByTestId("pending-link"), title: "Pending in December 2026" },
    { link: page.locator('[data-testid="category"][data-category="Other"]').getByRole("link"), title: "Other in December 2026" },
  ];
  for (const [i, n] of numbers.entries()) {
    await open(page, DECEMBER);
    const amount = await cents(i === 4 ? n.link.locator('[data-slot="money"]') : n.link);
    expect(amount, n.title).not.toBe(0);
    await n.link.click();
    await page.waitForURL((url) => url.pathname === "/activity");
    const heading = page.getByTestId("counted-heading");
    await expect(heading).toContainText(`${n.title}:`);
    expect(await cents(page.getByTestId("counted-amount")), n.title).toBe(amount);
    // The line above says what the rows add up to, and the header how many: the line under it doesn't repeat either.
    await expect(page.getByTestId("activity-summary")).toHaveText(/ · \d+ payments?( · |$)/);
    await expect(page.getByTestId("list-totals")).toHaveText("");
    await expect(page.getByTestId("activity-row").first()).toBeVisible();
    if (i === 2) await screenshot(page, testInfo, "home-paid-for-others-list", { fullPage: false });
    await expectFitsWidth(page);
  }
  // Paid for others lists only rows with someone else's share: Whole Foods, just yours, isn't there.
  await expect(page.getByTestId("activity-row").filter({ hasText: "Whole Foods" })).toHaveCount(0);
  // Clear filters drops the number and its line: the whole list again.
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByTestId("counted-heading")).toHaveCount(0);
  await expect(page).toHaveURL(/\/activity$/);
});

test("P38 Other is tappable like every category line, with a chevron; an ⓘ opens below the line it explains", async ({ page }) => {
  await open(page, DECEMBER);
  const other = page.locator('[data-testid="category"][data-category="Other"]');
  await expect(other.getByRole("link")).toHaveAttribute("href", /counts=yourSpend&groups=/);
  await expect(other.locator("svg")).toHaveCount(1);
  // Pending's meaning, in plain words, under its line: total paid on the line above stays in view.
  const term = page.getByTestId("pending").getByRole("button", { name: /pending/i });
  await term.click();
  const tip = page.getByRole("dialog").filter({ hasText: "It counts now, marked Pending until the bank finishes it" });
  await expect(tip).toBeVisible();
  const [tipBox, termBox, paidBox] = [await tip.boundingBox(), await term.boundingBox(), await page.getByTestId("total-paid").boundingBox()];
  expect(tipBox!.y, "the tip starts below the term").toBeGreaterThanOrEqual(termBox!.y + termBox!.height);
  expect(tipBox!.y).toBeGreaterThan(paidBox!.y + paidBox!.height);
});

test("P39 N15 everyone who owes you with a Venmo username has Remind; for Jordan, with none, one quiet line under the list sets it, with Undo", async ({ page, december }, testInfo) => {
  test.setTimeout(60_000);
  await open(page, DECEMBER);
  const owed = page.getByTestId("owed-row");
  const jordan = owed.filter({ hasText: "Jordan" });
  await expect(jordan, "Jordan owes you in the made-up December").toHaveCount(1);
  // No big button in anyone's row: Remind, or nothing, and the names whole.
  await expect(owed.getByRole("link", { name: /Venmo username/ })).toHaveCount(0);
  await expect(jordan.getByRole("link", { name: /^Remind / })).toHaveCount(0);
  for (const name of await owed.locator(".font-semibold.break-words").all()) {
    expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth), "a name is never cut").toBe(true);
  }
  // Jordan is the one without: the line under the list names him.
  const nudge = page.getByTestId("add-venmo");
  await expect(nudge).toHaveText("Add Jordan's Venmo username to send a reminder");
  await page.getByRole("list", { name: "Who owes you" }).scrollIntoViewIfNeeded();
  await screenshot(page, testInfo, "home-add-venmo", { fullPage: false });
  await nudge.click();
  await page.waitForURL((url) => url.pathname === `/people/${december.people["jordan"]}`);
  const sheet = page.getByRole("dialog", { name: "Jordan's Venmo username" });
  await expect(sheet).toBeVisible();
  const field = sheet.getByLabel("Venmo username");
  // 16px on a phone, so iOS doesn't zoom in on it (DESIGN.md).
  if (testInfo.project.name === "phone") expect(await field.evaluate((e) => getComputedStyle(e).fontSize)).toBe("16px");
  // Not a username: the sheet stays open and says why.
  await field.fill("jl");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByTestId("sheet-problem")).toHaveText("A Venmo username is 5 to 30 letters, numbers, - or _");
  // S7 said once, in the sheet: never again in the page's notice behind it.
  await expect(page.locator('[role="status"]', { hasText: "A Venmo username is 5" })).toHaveCount(0);
  await field.fill("@jordan-lee-example");
  await screenshot(page, testInfo, "person-venmo-sheet", { fullPage: false });
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Saved Jordan's Venmo username, @jordan-lee-example");
  await expect(page.getByTestId("venmo-username")).toHaveText("Venmo @jordan-lee-example");
  await expect(page.getByTestId("venmo-request")).toHaveAttribute("href", /recipients=jordan-lee-example/);

  // Home: Jordan has Remind now.
  await open(page, DECEMBER);
  await expect(jordan.getByRole("link", { name: /^Remind Jordan/ })).toHaveAttribute("href", /^https:\/\/venmo\.com\/\?.*recipients=jordan-lee-example/);
  // Everyone has one now: no line.
  await expect(page.getByTestId("add-venmo")).toHaveCount(0);

  // Undo on Jordan's page takes it back.
  await open(page, `/people/${december.people["jordan"]}`);
  await page.getByTestId("venmo-username").click();
  await page.getByRole("dialog").getByLabel("Venmo username").fill("");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Removed Jordan's Venmo username");
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("venmo-username")).toHaveText("Venmo @jordan-lee-example");
});
