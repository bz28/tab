import type { Page } from "@playwright/test";

import { addRows } from "./seed-accounts";
import { confirmDrafts, draftsLanded, expect, putInSplit, screenshot, test } from "./december";

/**
 * Shares still drafted in To review, in every payback list (S15–S18). Fake data: a $90.00 dinner split with Sam as a
 * draft, and a Venmo +$30.00 from Sam Park. In the queue, linking to the drafted share is a draft too, and Save
 * saves both, the split first; outside it, the share shows but can't be linked, and Tab says where to finish it.
 */
test.describe.configure({ timeout: 150_000 });

const card = (page: Page) => page.getByTestId("review-card");
const main = (page: Page) => page.getByTestId("main-action");
const openShares = (page: Page) => page.getByTestId("open-shares");

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** The dinner and Sam's Venmo, both in To review; the dinner drafted as split with Sam. */
async function draftedDinner(page: Page) {
  const [dinner, venmo] = await addRows(page, [
    { account: "Chase Sapphire", amount: -9000, name: "Dinner at Lupa", date: "2026-12-27" },
    { account: "Venmo", amount: 3000, name: 'Sam Park "lupa"', date: "2026-12-28" },
  ]);
  if (!dinner || !venmo) throw new Error("rows missing");
  await open(page, `/review?row=${dinner}`);
  await expect(card(page)).toContainText("Dinner at Lupa");
  await putInSplit(page, "Sam Park");
  await main(page).click();
  await draftsLanded(page);
  return { dinner, venmo };
}

test("S15 in To review: Sam's drafted share is at the top of his open shares, linking to it is a draft, and Save saves the split then the payback", async ({ page }, testInfo) => {
  const { dinner, venmo } = await draftedDinner(page);
  await open(page, `/review?row=${venmo}`);
  await expect(card(page)).toContainText("Is this Sam paying you back?");
  // The open shares view marks it too.
  await expect(page.getByRole("list", { name: "Sam Park's open shares" })).toContainText("Drafted in To review");
  await page.getByRole("button", { name: "Something else" }).click();
  const drafted = openShares(page).getByTestId("purchase").filter({ hasText: "Dinner at Lupa" });
  await expect(drafted).toContainText("Drafted in To review");
  await expect(drafted).toContainText("Sam owes $45.00");
  await screenshot(page, testInfo, "payback-drafted-share");
  await drafted.getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Dinner at Lupa")).toHaveValue("30.00");
  await main(page).click();
  const lines = await confirmDrafts(page);
  expect(lines).toEqual(expect.arrayContaining([expect.stringMatching(/^Dinner at Lupa .*→ split 2 with Sam/), expect.stringMatching(/^Sam Park \+\$30\.00 .*→ Dinner at Lupa \$30\.00/)]));
  // Both saved: the dinner is split, and Sam's share of it is paid back $30.00 of $45.00.
  await open(page, `/activity/${dinner}`);
  await expect(page.getByTestId("share").filter({ hasText: "Sam Park" })).toContainText("$15.00");
});

test("S16 outside To review: the Link sheet shows the drafted share, says it isn't saved yet, and Open in To review goes to the payment's card", async ({ page }) => {
  const { venmo } = await draftedDinner(page);
  await open(page, `/activity/${venmo}/link`);
  const drafted = openShares(page).getByTestId("purchase").filter({ hasText: "Dinner at Lupa" });
  await expect(drafted).toContainText("Drafted in To review");
  await drafted.getByRole("checkbox").click();
  await expect(drafted.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  const why = page.getByRole("alert").filter({ hasText: "drafted in To review, not saved yet" });
  await expect(why).toContainText("Sam's share of Dinner at Lupa");
  await why.getByRole("link", { name: "Open in To review" }).click();
  await page.waitForURL((url) => url.pathname === "/review" && url.searchParams.get("row") === venmo);
  await expect(card(page)).toContainText("Sam Park paid you");
});

test("S17 a payment in To review: Link on its row screen opens its card", async ({ page }) => {
  const { venmo } = await draftedDinner(page);
  await open(page, `/activity/${venmo}`);
  await page.getByRole("link", { name: "Link", exact: true }).first().click();
  await page.waitForURL((url) => url.pathname === "/review" && url.searchParams.get("row") === venmo);
  await expect(card(page)).toContainText("Is this Sam paying you back?");
});

test("S18 Sam's Paid me back lists his open shares, the drafted one marked, with where to save it", async ({ page, december }) => {
  const { dinner } = await draftedDinner(page);
  await open(page, `/people/${december.people["sam"]}`);
  await page.getByRole("button", { name: "Paid me back" }).click();
  const sheet = page.getByRole("dialog");
  const line = sheet.getByTestId("their-open-share").filter({ hasText: "Dinner at Lupa" });
  await expect(line).toContainText("Drafted in To review");
  await expect(line).toContainText("$45.00");
  // Explained in a line, not an alert: nothing was tried yet.
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  // In Another way, tapping it says why, once; going back to Link clears it.
  await sheet.getByRole("radio", { name: "Another way" }).click();
  await sheet.getByRole("checkbox", { name: /Dinner at Lupa/ }).click();
  await expect(sheet.getByRole("alert").filter({ hasText: "drafted in To review, not saved yet" })).toHaveCount(1);
  await expect(sheet.getByRole("checkbox", { name: /Dinner at Lupa/ })).toHaveAttribute("aria-checked", "false");
  await sheet.getByRole("radio", { name: "Link a transaction" }).click();
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await sheet.getByText(/drafted in To review, not saved yet/).getByRole("link", { name: "Open in To review" }).click();
  await page.waitForURL((url) => url.pathname === "/review" && url.searchParams.get("row") === dinner);
});

test("S18 N18 I covered it lists the drafted share too, and tapping it says it can't be covered yet, never paid", async ({ page, december }) => {
  await draftedDinner(page);
  await open(page, `/people/${december.people["sam"]}`);
  await page.getByRole("button", { name: "I covered it" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("checkbox", { name: /Dinner at Lupa/ }).click();
  const why = sheet.getByRole("alert").filter({ hasText: "drafted in To review, not saved yet" });
  await expect(why).toContainText("so it can't be covered here");
  await expect(why).not.toContainText(/\bpa(y|id)\b/);
  await expect(sheet.getByRole("checkbox", { name: /Dinner at Lupa/ })).toHaveAttribute("aria-checked", "false");
});
