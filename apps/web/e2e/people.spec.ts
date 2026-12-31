import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, isPhone, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * Money in from someone who owes nothing ("What did Sean pay you back for?"),
 * the Link sheet's same flow, and People: + Add person, rename, Paid me back
 * (a transaction, cash, another way), what they owed before Tab, and remove.
 * Phone and laptop, both themes for the card.
 */
test.describe.configure({ timeout: 120_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const card = (page: Page) => page.getByTestId("review-card");
const main = (page: Page) => page.getByTestId("main-action");
const purchase = (page: Page, name: string) => page.getByTestId("purchase").filter({ hasText: name });
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();

/** A fresh December plus Island Grind −$173.65 and a Venmo +$47.00 from Sean Diaz, whom Tab doesn't know. */
async function withSean(email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--new-sender");
  return JSON.parse(stdout) as DecemberIds;
}

test("N1 N2 N4 money in from someone new: what did Sean pay you back for? Island Grind, one change, Sean settled; Undo takes it all back", async ({ page, workerEmail }, testInfo) => {
  const ids = await withSean(workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  // N1: the Venmo row reads as Sean, its note apart.
  await expect(card(page).getByRole("heading", { level: 2 })).toHaveText("Sean Diaz");
  await expect(page.getByTestId("venmo-note")).toHaveText("“coffee run ☕”");
  await expect(card(page)).toContainText("What did Sean pay you back for?");
  await expect(page.getByTestId("new-person")).toHaveText("Sean Diaz is new to Tab: saving adds them to People.");
  await expect(card(page)).not.toContainText("Tap who sent it");
  await expect(card(page)).not.toContainText("No one owes you anything");
  // Newest first (New Year's Eve's Bar Goto, then on back), older history too (November's Whole Foods is there).
  await expect(page.getByTestId("purchase").first()).toContainText("Bar Goto");
  await expect(purchase(page, "Island Grind")).toHaveCount(1);
  await expect(purchase(page, "Whole Foods").last()).toContainText("Nov");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "money-in-what-for-night");
  await page.emulateMedia({ colorScheme: "light" });
  await purchase(page, "Island Grind").getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Island Grind")).toHaveValue("47.00");
  await expect(page.getByTestId("adds-up")).toHaveText("Adds up to $47.00 ✓");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "money-in-what-for");
  await main(page).click();
  await expect(page.getByTestId("undo-bar")).toContainText("Sean paid you back $47.00 for Island Grind");

  // Sean is on People, settled; Island Grind is split: your part $126.65.
  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Sean Diaz" })).toContainText("settled");
  await open(page, `/activity/${ids.rows["island-grind"]}`);
  await expect(page.getByRole("main")).toContainText("$126.65");
  await expect(page.getByRole("main")).toContainText("Sean Diaz");

  // Undo from the payment's own history: all of it goes, Sean too.
  await open(page, `/activity/${ids.rows["venmo-sean-47"]}`);
  await page.getByRole("button", { name: /^Undo paid back/ }).click();
  await expect(page.getByText(/· undone/)).toBeVisible();
  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Sean Diaz" })).toHaveCount(0);
});

test("N3 several purchases: amounts change, Save waits until they add up, or you leave the rest on the payment", async ({ page, workerEmail }) => {
  const ids = await withSean(workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  await page.getByLabel("Find a purchase").fill("whole");
  await expect(page.getByTestId("purchase")).toHaveCount(2);
  await purchase(page, "Whole Foods").first().getByRole("checkbox").click();
  await page.getByLabel("Find a purchase").fill("");
  await purchase(page, "Island Grind").getByRole("checkbox").click();
  // Whole Foods took the whole $47.00 first; Island Grind gets what's left: nothing yet.
  await page.getByLabel("Amount for Whole Foods").fill("20");
  await page.getByLabel("Amount for Island Grind").fill("20");
  await expect(page.getByTestId("adds-up")).toHaveText("$40.00 of $47.00 · $7.00 to go");
  await main(page).click();
  await expect(card(page).getByRole("alert")).toContainText("$7.00 to go");
  await page.getByLabel("Amount for Island Grind").fill("30");
  await expect(page.getByTestId("adds-up")).toHaveText("$3.00 over");
  await page.getByLabel("Amount for Island Grind").fill("20");
  await page.getByText(/Leave the \$7\.00 on the payment/).click();
  await main(page).click();
  await expect(page.getByTestId("undo-bar")).toContainText("Sean paid you back $40.00 for 2 purchases · $7.00 left");
});

test("N3 money in from someone who owes: their shares, named by purchase and person; Something else, Income or a gift, Refund", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["zelle-alex-110"]}`);
  // A bank's "Zelle from Alex Chen" is Alex's, by the same name reader.
  await expect(card(page)).toContainText("Is this Alex paying you back?");
  await expect(page.getByRole("checkbox", { name: /Alex's share of Los Tacos No\. 1/ })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /What Alex owed before Tab/ })).toBeVisible();
  await expect(page.getByTestId("left-over")).toHaveText(/Left over · stays on the payment to link later\s*\$30\.00/);
  await page.getByRole("button", { name: "Something else" }).click();
  await expect(card(page)).toContainText("What did Alex pay you back for?");
  // Alex's own open share shows on its purchase.
  await expect(purchase(page, "Los Tacos No. 1")).toContainText("Alex owes $40.00");
  await page.getByRole("button", { name: "Refund" }).click();
  await expect(card(page)).toContainText("Which purchase does it refund?");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /^Income or a gift/ }).click();
  await expect(page.getByTestId("undo-bar")).toContainText("Zelle from Alex Chen: income or a gift, not a payback");
});

test("N10 the Link sheet: the same flow, nothing picked for anyone until you tap", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  await expect(page.getByText("What did Alex pay you back for?")).toBeVisible();
  await expect(page.getByLabel("Who it's from")).toHaveValue("Alex Chen");
  for (const box of await page.getByTestId("purchase").getByRole("checkbox").all()) await expect(box).toHaveAttribute("aria-checked", "false");
  // Save before picking anything saves nothing, and says what's missing.
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("link-problem")).toHaveText("Tap what Alex paid you back for");
  await expect(page.getByTestId("linked")).toHaveCount(0);
  await expect(page.getByText("Nobody owes you anything")).toHaveCount(0);
  await purchase(page, "Los Tacos No. 1").getByRole("checkbox").click();
  // What Alex owes on it, not more.
  await expect(page.getByLabel("Amount for Los Tacos No. 1")).toHaveValue("40.00");
  await page.getByText(/Leave the \$110\.00 on the payment/).click();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1");
  await expect(page.getByTestId("linked")).toContainText("$40.00");
});

test("N5 N9 + Add person with what they already owe; someone new shows as a face on a review card", async ({ page }, testInfo) => {
  await open(page, "/people");
  await page.getByRole("button", { name: "Add person" }).click();
  // Add is never greyed out: pressed with no name, it says what's missing.
  await page.getByRole("button", { name: "Add them" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Give it a name");
  await page.getByLabel("Name").fill("Riley Kim");
  await page.getByLabel("They already owe you").fill("42.50");
  await screenshot(page, testInfo, "people-add", { fullPage: false });
  await page.getByRole("button", { name: "Add Riley Kim" }).click();
  await saved(page, "Added Riley Kim, who owes you $42.50");
  await expect(page.getByTestId("person").filter({ hasText: "Riley Kim" })).toContainText("$42.50");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill("Pat Lee");
  await page.getByRole("button", { name: "Add Pat Lee" }).click();
  await saved(page, "Added Pat Lee");
  // N9: never owed anything: "nothing yet", not "settled".
  await expect(page.getByTestId("person").filter({ hasText: "Pat Lee" })).toContainText("nothing yet");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "people-list");
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  await expect(page.getByTestId("person").filter({ hasText: "Pat Lee" })).toHaveCount(0);
});

test("N5 someone added shows as a face on a money-out card", async ({ page, december }) => {
  await open(page, "/people");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill("Riley Kim");
  await page.getByRole("button", { name: "Add Riley Kim" }).click();
  await saved(page, "Added Riley Kim");
  await open(page, `/review?row=${december.rows["venmo-to-jordan"]}`);
  await expect(card(page).getByRole("checkbox", { name: /^Riley Kim/ })).toBeVisible();
});

test("N6 N7 N8 a person's page: rename, what they owed before Tab, paid me back in cash (edit, undo), another way, a transaction; remove", async ({ page, december }, testInfo) => {
  const jordan = december.people["jordan"];
  await open(page, `/people/${jordan}`);
  // Nothing to remove: Jordan is on rows.
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);

  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Give it a name");
  await page.getByRole("dialog").getByLabel("Name").fill("Jordan L.");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await saved(page, "Renamed Jordan Lee to Jordan L.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jordan L.");

  await page.getByRole("button", { name: "Add what they owed before Tab" }).click();
  await page.getByLabel("What they owed before Tab").fill("30");
  await page.getByRole("button", { name: "Add it" }).click();
  await saved(page, "Jordan L. owed $30.00 before Tab");
  await expect(page.getByTestId("card-owes-you")).toContainText("$50.00");

  // Cash: amount, date, note; oldest first.
  await page.getByRole("button", { name: "Paid me back" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio")).toHaveText(["Link a transaction", "Cash", "Other"]);
  await dialog.getByRole("radio", { name: "Cash" }).click();
  await dialog.getByLabel("Amount").fill("20");
  await dialog.getByLabel("Date").fill("2026-12-29");
  await dialog.getByLabel("Note").fill("at the bar");
  await screenshot(page, testInfo, "person-paid-me-back", { fullPage: false });
  await dialog.getByRole("button", { name: "Record cash" }).click();
  await saved(page, "Paid in cash · $20.00");
  const item = page.getByTestId("person-item").filter({ hasText: "Paid in cash" });
  await expect(item).toContainText("Paid in cash · $20.00 · Dec 29 · at the bar");
  await expect(page.getByTestId("card-owes-you")).toContainText("$30.00");

  // Edit it: $25 now.
  await item.getByRole("button", { name: "Edit" }).click();
  await dialog.getByLabel("Amount").fill("25");
  await dialog.getByRole("button", { name: "Save" }).click();
  await saved(page, "Paid in cash · $25.00");
  await expect(page.getByTestId("card-owes-you")).toContainText("$25.00");
  // Undo the edit: back to $20.
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  await expect(page.getByTestId("card-owes-you")).toContainText("$30.00");

  // Another way, in your words.
  await page.getByRole("button", { name: "Paid me back" }).click();
  await dialog.getByRole("radio", { name: "Other" }).click();
  await dialog.getByLabel("Amount").fill("4");
  await dialog.getByLabel("How they paid", { exact: true }).fill("Apple Cash");
  await dialog.getByRole("button", { name: "Record it" }).click();
  await saved(page, "Paid by Apple Cash · $4.00");
  await expect(page.getByTestId("person-item").filter({ hasText: "Paid by Apple Cash" })).toContainText("$4.00");

  // A transaction: money in, newest first; it pays the oldest shares.
  await page.getByRole("button", { name: "Paid me back" }).click();
  await dialog.getByLabel("Find a payment").fill("deposit");
  await dialog.getByRole("button", { name: /Mobile deposit/ }).click();
  await saved(page, "Linked Mobile deposit to Jordan");
  await expect(page.getByTestId("card-owes-you")).toContainText("$0.00");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "person-history");

  // N8: someone on nothing can be removed, and Undo brings them back.
  await open(page, "/people");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill("Pat Lee");
  await page.getByRole("button", { name: "Add Pat Lee" }).click();
  await saved(page, "Added Pat Lee");
  await page.getByTestId("person").filter({ hasText: "Pat Lee" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove Pat" }).click();
  await page.waitForURL((url) => url.pathname === "/people");
  await expect(page.getByRole("status")).toContainText("Removed Pat Lee");
  await expect(page.getByTestId("person").filter({ hasText: "Pat Lee" })).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("person").filter({ hasText: "Pat Lee" })).toHaveCount(1);
  if (isPhone(testInfo)) await expectFitsWidth(page);
});

test("N10 every way into Link (a row's Link, a person's history, a share's payment): nothing picked for anyone, and after a save nothing is picked again", async ({ page, december }) => {
  const nothingPicked = async () => {
    await expect(page.getByTestId("purchases")).toBeVisible();
    for (const box of await page.getByTestId("purchase").getByRole("checkbox").all()) await expect(box).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("link-problem")).toContainText("paid you back for");
  };
  // From the row screen: Alex's $150 Venmo, its Link.
  await open(page, `/activity/${december.rows["venmo-alex-150"]}`);
  await page.getByRole("link", { name: "Link", exact: true }).click();
  await page.waitForURL(/\/link/);
  await expect(page.getByLabel("Who it's from")).toHaveValue("Alex Chen");
  await nothingPicked();
  // Save one purchase; the sheet comes back with nothing picked and Save waiting.
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await page.getByText(/Leave the \$110\.00 on the payment/).click();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1 · $110.00 left");
  await nothingPicked();
  await expect(page.getByLabel("Who it's from")).toHaveValue("Alex Chen");

  // From Alex's page: a payment in his history opens its Link the same way.
  await open(page, `/people/${december.people["alex"]}`);
  await page.locator(`[data-testid="person-item"] a[href*="${december.rows["venmo-alex-150"]}/link"]`).first().click();
  await page.waitForURL(/\/link/);
  await expect(page.getByLabel("Who it's from")).toHaveValue("Alex Chen");
  await nothingPicked();

  // A bank deposit names no one: its own name, nothing picked, nobody else put in.
  await open(page, `/activity/${december.rows["deposit"]}/link`);
  await expect(page.getByLabel("Who it's from")).toHaveValue("Mobile deposit");
  await nothingPicked();
});

test("N10 What's owed follows the person From names: another name shows their own shares and what they owed before Tab, never the matched sender's", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  const tacos = page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" });
  await expect(tacos).toContainText("Alex owes $40.00");
  await expect(page.getByTestId("purchase").filter({ hasText: "What Alex owed before Tab" })).toContainText("$40.00");
  await page.getByLabel("Who it's from").fill("Sam Park");
  await expect(page.getByText("What did Sam pay you back for?")).toBeVisible();
  await expect(tacos).not.toContainText("owes");
  await expect(page.getByTestId("purchase").filter({ hasText: "What Alex owed before Tab" })).toHaveCount(0);
  await expect(page.getByTestId("purchase").filter({ hasText: "Ticketmaster" })).toContainText("Sam owes $70.00");
  // Filled with what Sam owes on it, not your part.
  await page.getByTestId("purchase").filter({ hasText: "Ticketmaster" }).getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Ticketmaster")).toHaveValue("70.00");
  // A refunded purchase: Sam can pay what he already owes on it (his share after the refund)...
  const carbone = page.getByTestId("purchase").filter({ hasText: "Carbone" }).filter({ hasText: "has a refund" });
  await expect(carbone).toContainText("Sam owes $30.00");
  await carbone.getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Carbone")).toHaveValue("30.00");
  // ...but for Alex, who owes nothing on it, it can't be picked here, and says why.
  await page.getByLabel("Who it's from").fill("Alex Chen");
  await carbone.getByRole("checkbox").click();
  await expect(page.getByRole("alert").filter({ hasText: "has a refund, and Alex owes nothing on it" })).toBeVisible();
  await expect(carbone.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  // In Refund, the note doesn't apply (any purchase can be tapped), so it goes; Back brings it back.
  await page.getByRole("button", { name: "Refund" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "owes nothing" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Alex owes nothing" })).toBeVisible();
  // The note follows From: Sam owes on it, so it goes.
  await page.getByLabel("Who it's from").fill("Sam Park");
  await expect(page.getByRole("alert").filter({ hasText: "Alex owes nothing" })).toHaveCount(0);
  // Someone new owes nothing on it, and it says so by name.
  await page.getByLabel("Who it's from").fill("Riley Stone");
  await carbone.getByRole("checkbox").click();
  await expect(page.getByRole("alert").filter({ hasText: "has a refund, and Riley owes nothing on it" })).toBeVisible();
  // With From empty, it names no one.
  await page.getByLabel("Who it's from").fill("");
  await carbone.getByRole("checkbox").click();
  await expect(page.getByRole("alert").filter({ hasText: "has a refund: say who it's from first" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "them owes" })).toHaveCount(0);
});

