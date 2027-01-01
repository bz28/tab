import type { Page } from "@playwright/test";

import { addRows } from "./seed-accounts";
import { confirmDrafts, expect, screenshot, test } from "./december";

/**
 * Who sent money in (S9–S13): "Who is this?" on the money-in card and the Link sheet. Picking who a bank name is
 * teaches Tab that name, so the next payment from it is theirs by itself, and the card says so. Fake names only.
 */
test.describe.configure({ timeout: 150_000 });

const card = (page: Page) => page.getByTestId("review-card");
const main = (page: Page) => page.getByTestId("main-action");
const whoIs = (page: Page) => page.getByTestId("who-is-this");
const search = (page: Page) => whoIs(page).getByRole("searchbox", { name: "Find who sent it" });
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test("S9 S10 pick Sam Park for a payment from Sam P; the next payment from Sam P is his by itself, on the card and the Link sheet", async ({ page, december }, testInfo) => {
  const [first, second] = await addRows(page, [
    { account: "Venmo", amount: 3000, name: 'Sam P "dinner"', date: "2026-12-27" },
    { account: "Venmo", amount: 2000, name: 'Sam P "drinks"', date: "2026-12-29" },
  ]);
  // The first: Tab doesn't know "Sam P", so it asks.
  await open(page, `/activity/${first}/link`);
  await expect(whoIs(page)).toContainText("From Sam P, as the bank names them. Who is this?");
  await search(page).fill("sam");
  // After typing, so the page is hydrated before the screenshot hides the caret.
  await screenshot(page, testInfo, "who-is-this");
  await whoIs(page).getByRole("checkbox", { name: "Sam Park", exact: true }).click();
  await expect(whoIs(page)).toContainText("Sam P is Sam Park");
  await expect(whoIs(page)).toContainText("Tab remembers this when you save what they paid you back for.");
  await expect(page.getByTestId("purchase").filter({ hasText: "Ticketmaster" })).toContainText("Sam owes $70.00");
  await page.getByTestId("purchase").filter({ hasText: "Ticketmaster" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await saved(page, /Sam paid you back \$30\.00 for Ticketmaster/);

  // The second matches by itself: the card says who, and asks about his shares.
  await open(page, `/review?row=${second}`);
  await expect(card(page)).toContainText("Sam P paid you");
  await expect(whoIs(page)).toContainText("Sam P is Sam Park");
  await expect(whoIs(page)).not.toContainText("Tab remembers this");
  await expect(card(page)).toContainText("Is this Sam paying you back?");
  await screenshot(page, testInfo, "who-is-this-remembered");
  // And on its Link sheet.
  await open(page, `/activity/${second}/link`);
  await expect(whoIs(page)).toContainText("Sam P is Sam Park");
  await expect(page.getByTestId("purchase").filter({ hasText: "Ticketmaster" })).toContainText("Sam owes $40.00");

  // S13 Sam's page lists the name; Remove stops the match (with Undo).
  await open(page, `/people/${december.people["sam"]}`);
  await expect(page.getByTestId("goes-by")).toHaveText(/Sam P/);
  await page.getByRole("button", { name: "Remove Sam P" }).click();
  await saved(page, "Payments from Sam P no longer match Sam");
  await expect(page.getByTestId("goes-by")).toHaveCount(0);
  await open(page, `/activity/${second}/link`);
  await expect(whoIs(page)).toContainText("Who is this?");
});

test("S11 add someone new from the sender, with the name changed first: not saved yet, made at Save, and remembered", async ({ page }) => {
  const [first, second] = await addRows(page, [
    { account: "Venmo", amount: 2500, name: 'Riles "lunch"', date: "2026-12-27" },
    { account: "Venmo", amount: 1500, name: 'Riles "coffee"', date: "2026-12-29" },
  ]);
  await open(page, `/review?row=${first}`);
  await expect(whoIs(page).getByRole("button", { name: "Add “Riles” as a new person" })).toBeVisible();
  await search(page).fill("Riley Stone");
  await whoIs(page).getByRole("button", { name: "Add “Riley Stone” as a new person" }).click();
  await expect(whoIs(page)).toContainText("Riles is someone new, Riley Stone");
  await expect(whoIs(page)).toContainText("Added to People when you save what they paid you back for.");
  await expect(card(page)).toContainText("What did Riley pay you back for?");
  await page.getByTestId("purchase").filter({ hasText: "Whole Foods" }).first().getByRole("checkbox").click();
  await main(page).click();
  // Not saved yet: Riley isn't on People until Save.
  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Riley Stone" })).toHaveCount(0);
  expect(await confirmDrafts(page)).toEqual(expect.arrayContaining([expect.stringMatching(/^Riles \+\$25\.00 .*→ Whole Foods \$25\.00/)]));
  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Riley Stone" })).toHaveCount(1);
  // The second payment from Riles is Riley's by itself.
  await open(page, `/review?row=${second}`);
  await expect(whoIs(page)).toContainText("Riles is Riley Stone");
});

test("S12 change the match: a payment from Sam P that Tab takes to be Sam is Jordan's instead; Save moves the name", async ({ page, december }) => {
  const [first, second] = await addRows(page, [
    { account: "Venmo", amount: 3000, name: 'Sam P "dinner"', date: "2026-12-27" },
    { account: "Venmo", amount: 2000, name: 'Sam P "drinks"', date: "2026-12-29" },
  ]);
  await open(page, `/activity/${first}/link`);
  await search(page).fill("Sam Park");
  await whoIs(page).getByRole("checkbox", { name: "Sam Park", exact: true }).click();
  await page.getByTestId("purchase").filter({ hasText: "Ticketmaster" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await saved(page, /Sam paid you back/);

  await open(page, `/review?row=${second}`);
  await expect(whoIs(page)).toContainText("Sam P is Sam Park");
  await whoIs(page).getByRole("button", { name: "Change who Sam P is" }).click();
  await search(page).fill("jordan");
  await whoIs(page).getByRole("checkbox", { name: "Jordan Lee", exact: true }).click();
  await expect(whoIs(page)).toContainText("Sam P is Jordan Lee");
  await expect(whoIs(page)).toContainText("Tab remembers this when you save what they paid you back for.");
  // Jordan owes you: the card asks about his open shares now, and linking to them is the answer.
  await expect(card(page)).toContainText("Is this Jordan paying you back?");
  // Nothing is ticked for you: tick his newest open share.
  await page.getByRole("list", { name: "Jordan Lee's open shares" }).getByRole("checkbox").first().click();
  await main(page).click();
  expect(await confirmDrafts(page)).toEqual(expect.arrayContaining([expect.stringMatching(/^Sam P \+\$20\.00 .*→/)]));
  await open(page, `/people/${december.people["jordan"]}`);
  await expect(page.getByTestId("goes-by")).toHaveText(/Sam P/);
  await open(page, `/people/${december.people["sam"]}`);
  await expect(page.getByTestId("goes-by")).toHaveCount(0);
});
