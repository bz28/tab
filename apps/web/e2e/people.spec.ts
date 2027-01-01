import type { Page } from "@playwright/test";

import { confirmDrafts, expect, expectFitsWidth, isPhone, runDecember, screenshot, test, type DecemberIds, openPaidBack } from "./december";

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
/** "Who is this?" on money in: who Tab takes the sender to be, or the search to say. */
const whoIs = (page: Page) => page.getByTestId("who-is-this");
/** Says who sent it: one of your people by name, or someone new ("Add … as a new person"). */
async function sentBy(page: Page, name: string, { isNew = false } = {}) {
  const change = whoIs(page).getByRole("button", { name: /^Change who/ });
  if (await change.isVisible()) await change.click();
  await whoIs(page).getByRole("searchbox", { name: "Find who sent it" }).fill(name);
  if (isNew) await whoIs(page).getByRole("button", { name: `Add “${name}” as a new person` }).click();
  else await whoIs(page).getByRole("checkbox", { name, exact: true }).click();
}

/** A fresh December plus Island Grind −$173.65 and a Venmo +$47.00 from Sean Diaz, whom Tab doesn't know. */
async function withSean(email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--new-sender");
  return JSON.parse(stdout) as DecemberIds;
}

test("N1 N2 N4 X1 X4 X5 X8 money in from someone new: what did Sean pay you back for? Island Grind, one change, Sean settled; Undo takes it all back", async ({ page, workerEmail }, testInfo) => {
  const ids = await withSean(workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  // N1: the Venmo row reads as Sean, its note apart.
  await expect(card(page).getByRole("heading", { level: 2 })).toHaveText("Sean Diaz paid you");
  await expect(page.getByTestId("venmo-note")).toHaveText("“coffee run ☕”");
  // X1 X8: no one said yet: "What's this $47.00?". Activity lists it as a Payback waiting to be linked, so the main
  // button asks who sent it (Income or a gift beside it), and no purchase list until you say who.
  await expect(page.getByTestId("whats-this")).toHaveText("What's this $47.00?");
  await expect(main(page)).toHaveText(/^Who is this\?/);
  await expect(page.getByRole("button", { name: /^Income or a gift/ })).toHaveCount(1);
  await expect(page.getByTestId("purchase")).toHaveCount(0);
  // Pressed, it says why right at the button and puts you in the search; it drafts nothing.
  await main(page).click();
  await expect(page.getByTestId("main-problem")).toHaveText("Say who sent it first, or tap Income or a gift");
  await expect(whoIs(page).getByRole("searchbox", { name: "Find who sent it" })).toBeFocused();
  await expect(page.getByTestId("save-all")).toHaveCount(0);
  // N4 "Who is this?": Sean as the bank wrote him, one tap from being added.
  await expect(whoIs(page)).toContainText("From Sean Diaz, as the bank names them. Who is this?");
  await expect(whoIs(page).getByRole("button", { name: "Add “Sean Diaz” as a new person" })).toBeVisible();
  await expect(card(page)).not.toContainText("Tap who sent it");
  await expect(card(page)).not.toContainText("No one owes you anything");
  await whoIs(page).getByRole("button", { name: "Add “Sean Diaz” as a new person" }).click();
  await expect(whoIs(page)).toContainText("Sean Diaz is someone new, Sean Diaz");
  await expect(card(page)).toContainText("What did Sean pay you back for?");
  await expect(page.getByTestId("whats-this")).toHaveCount(0);
  await expect(main(page)).toHaveText(/^Save · Next/);
  // X4: the list is longer than the screen, in the page's one scroll (no scroll inside the card); the main button stays in view at the bottom.
  await expect(page.getByTestId("purchases")).toHaveCSS("overflow-y", "visible");
  await expect(main(page)).toBeInViewport();
  await page.getByTestId("purchase").last().scrollIntoViewIfNeeded();
  await expect(main(page)).toBeInViewport();
  // X5: up to the day it came in (Dec 28), newest first, older history too (November's Whole Foods is there); New
  // Year's Eve's Bar Goto is after it, folded under Later purchases.
  await expect(page.getByTestId("purchases").getByTestId("purchase").first()).toContainText("Sat, Dec 26");
  await expect(purchase(page, "Island Grind")).toHaveCount(1);
  await expect(purchase(page, "Whole Foods").last()).toContainText("Nov");
  await expect(purchase(page, "Bar Goto")).toHaveCount(0);
  await page.getByTestId("later-purchases").getByRole("button", { name: /Later purchases/ }).click();
  await expect(page.getByTestId("later-purchases").getByTestId("purchase").first()).toContainText("Bar Goto");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "money-in-what-for-night");
  await page.emulateMedia({ colorScheme: "light" });
  await purchase(page, "Island Grind").getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Island Grind")).toHaveValue("47.00");
  // The footer by the button says what Save does (AA6).
  await expect(page.getByTestId("link-left")).toHaveText("Sean paid you back $47.00 for Island Grind");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "money-in-what-for");
  await main(page).click();
  expect(await confirmDrafts(page)).toEqual([expect.stringMatching(/^Sean Diaz \+\$47\.00 · \w+ \d+ → Island Grind \$47\.00/)]);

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

test("N3 AA7 several purchases: amounts change; what they leave is said by the button, left on the payment unless you count it as income", async ({ page, workerEmail }) => {
  const ids = await withSean(workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  await sentBy(page, "Sean Diaz", { isNew: true });
  await page.getByLabel("Find a purchase").fill("whole");
  await expect(page.getByTestId("purchases").getByTestId("purchase")).toHaveCount(2);
  await purchase(page, "Whole Foods").first().getByRole("checkbox").click();
  await page.getByLabel("Find a purchase").fill("");
  await purchase(page, "Island Grind").getByRole("checkbox").click();
  // Whole Foods took the whole $47.00 first; Island Grind gets what's left: nothing yet.
  await page.getByLabel("Amount for Whole Foods").fill("20");
  await page.getByLabel("Amount for Island Grind").fill("20");
  await expect(page.getByTestId("rest-left")).toHaveText("$7.00 left on the payment");
  await expect(page.getByRole("radio", { name: "Leave it" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("Amount for Island Grind").fill("30");
  await expect(page.getByTestId("link-problem")).toHaveText("$3.00 over: it can't cover more than came in");
  await page.getByLabel("Amount for Island Grind").fill("20");
  await expect(page.getByTestId("rest-left")).toHaveText("$7.00 left on the payment");
  // Leave it is already chosen: one tap saves.
  await main(page).click();
  expect(await confirmDrafts(page)).toEqual([expect.stringMatching(/Sean Diaz \+\$47\.00 · \w+ \d+ → Whole Foods \$20\.00, Island Grind \$20\.00 · \$7\.00 left/)]);
});

test("N3 X2 X3 money in from someone who owes: their shares, newest first, none ticked, named by purchase and person; Something else, Income or a gift, Refund", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["zelle-alex-110"]}`);
  // A bank's "Zelle from Alex Chen" is Alex's, by the same name reader.
  await expect(card(page).getByRole("heading", { level: 2 })).toHaveText("Alex Chen paid you · Zelle");
  await expect(card(page)).toContainText("Is this Alex paying you back?");
  // X2: newest first (the Dec 10 tacos over what he owed before Tab, Nov 30), and nothing ticked for you.
  const shares = page.getByRole("list", { name: "Alex Chen's open shares" }).getByRole("checkbox");
  await expect(shares.nth(0)).toHaveAccessibleName(/Alex's share of Los Tacos No\. 1/);
  await expect(shares.nth(1)).toHaveAccessibleName(/What Alex owed before Tab/);
  for (const box of await shares.all()) await expect(box).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("left-over")).toHaveText(/Left over · stays on the payment to link later\s*\$110\.00/);
  await expect(main(page)).toHaveText(/^Link · Next/);
  await main(page).click();
  await expect(page.getByTestId("main-problem")).toHaveText("Tick a share it paid back, or choose Something else.");
  await shares.nth(0).click();
  await expect(main(page)).toHaveText(/^Yes, link \$40\.00 · Next/);
  await expect(page.getByTestId("left-over")).toHaveText(/\$70\.00/);
  await page.getByRole("button", { name: "Something else" }).click();
  await expect(card(page)).toContainText("What did Alex pay you back for?");
  // Alex's own open share shows on its purchase.
  await expect(purchase(page, "Los Tacos No. 1")).toContainText("Alex owes $40.00");
  await page.getByRole("button", { name: "Refund" }).click();
  await expect(card(page)).toContainText("Refund of which charge?");
  await page.getByRole("button", { name: "Not a refund" }).click();
  await page.getByRole("button", { name: /^Income or a gift/ }).click();
  expect(await confirmDrafts(page)).toEqual([expect.stringMatching(/^Zelle from Alex Chen \+\$[\d.,]+ · \w+ \d+ → Income/)]);
});

test("X2 a share of exactly the payment isn't ticked either: Alex's $40.00 Venmo, with his $40.00 shares open", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["venmo-alex-40"]}`);
  const shares = page.getByRole("list", { name: "Alex Chen's open shares" }).getByRole("checkbox");
  await expect(shares.filter({ hasText: "$40.00" }).first()).toBeVisible();
  for (const box of await shares.all()) await expect(box).toHaveAttribute("aria-checked", "false");
  await expect(main(page)).toHaveText(/^Link · Next/);
});

test("N10 the Link sheet: the same flow, nothing picked for anyone until you tap", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  await expect(page.getByRole("heading", { level: 1, name: "What was Alex's $150.00 for?" })).toBeVisible();
  await expect(whoIs(page)).toContainText("From Alex Chen");
  for (const box of await page.getByTestId("purchase").getByRole("checkbox").all()) await expect(box).toHaveAttribute("aria-checked", "false");
  // Save before picking anything saves nothing, and says what's missing.
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("link-problem")).toHaveText("Tap what Alex paid you back for");
  await expect(page.getByTestId("linked")).toHaveCount(0);
  await expect(page.getByText("Nobody owes you anything")).toHaveCount(0);
  await purchase(page, "Los Tacos No. 1").getByRole("checkbox").click();
  // What Alex owes on it, not more.
  await expect(page.getByLabel("Amount for Los Tacos No. 1")).toHaveValue("40.00");
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1 · $110.00 left on the payment");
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

  // Another way, Cash: amount (starting at all they owe), date, note; oldest first.
  await page.getByRole("button", { name: "Paid me back" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radiogroup", { name: "How they paid you back" }).getByRole("radio")).toHaveText(["Link a transaction", "Another way"]);
  await dialog.getByRole("radio", { name: "Another way" }).click();
  await expect(dialog.getByRole("radiogroup", { name: "How they paid", exact: true }).getByRole("radio")).toHaveText(["Cash", "Zelle", "Other"]);
  await expect(dialog.getByRole("radio", { name: "Cash" })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByLabel("Amount")).toHaveValue("50.00");
  await dialog.getByLabel("Amount").fill("20");
  await dialog.getByLabel("Date").fill("2026-12-29");
  await dialog.getByLabel("Note").fill("at the bar");
  await screenshot(page, testInfo, "person-paid-me-back", { fullPage: false });
  await dialog.getByRole("button", { name: "Record cash" }).click();
  await saved(page, "Paid in cash · $20.00");
  await openPaidBack(page);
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
  await dialog.getByRole("radio", { name: "Another way" }).click();
  await dialog.getByRole("radio", { name: "Other", exact: true }).click();
  await dialog.getByLabel("Amount").fill("4");
  await dialog.getByLabel("How they paid, in your words").fill("Apple Cash");
  await dialog.getByRole("button", { name: "Record it" }).click();
  await saved(page, "Paid by Apple Cash · $4.00");
  await openPaidBack(page);
  await expect(page.getByTestId("person-item").filter({ hasText: "Paid by Apple Cash" })).toContainText("$4.00");

  // A transaction: money in, newest first; it pays the oldest shares.
  await page.getByRole("button", { name: "Paid me back" }).click();
  await dialog.getByLabel("Find a payment").fill("deposit");
  await dialog.getByRole("button", { name: /Mobile deposit/ }).click();
  // It says what it linked, and whose: what Jordan still owed ($26.00) of the $500.00.
  await saved(page, "Linked $26.00 from Jordan");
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

test("N10 every way into Link (a row's Link, a person's history, a share's payment): nothing picked for anyone, and after a save nothing is picked again", async ({ page, workerEmail }) => {
  // Alex's $150 Venmo, already reviewed: with money left it's still in To review (AA1), so its row's Link is its card
  // (S17); the Link sheet is its own address, and a person's history opens it too.
  const december = JSON.parse((await runDecember(workerEmail, "--reviewed", "venmo-alex-150")).stdout) as DecemberIds;
  const nothingPicked = async () => {
    await expect(page.getByTestId("purchases")).toBeVisible();
    for (const box of await page.getByTestId("purchase").getByRole("checkbox").all()) await expect(box).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("link-problem")).toContainText("paid you back for");
  };
  // From the row screen: Alex's $150 Venmo, its Link: its card in To review, where money left waits.
  await open(page, `/activity/${december.rows["venmo-alex-150"]}`);
  await page.getByRole("link", { name: "Link", exact: true }).click();
  await page.waitForURL(/\/review\?row=/);
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  await expect(whoIs(page)).toContainText("From Alex Chen");
  await nothingPicked();
  // Save one purchase; the sheet comes back with nothing picked and Save waiting.
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1 · $110.00 left on the payment");
  await nothingPicked();
  await expect(whoIs(page)).toContainText("From Alex Chen");

  // From Alex's page: a payment in his history opens its Link the same way.
  await open(page, `/people/${december.people["alex"]}`);
  await openPaidBack(page);
  await page.locator(`[data-testid="person-payment"] a[href*="${december.rows["venmo-alex-150"]}/link"]`).first().click();
  await page.waitForURL(/\/link/);
  await expect(whoIs(page)).toContainText("From Alex Chen");
  await nothingPicked();

  // A bank deposit names no one: Who is this?, nothing picked, nobody put in, and its words never offered as a person.
  await open(page, `/activity/${december.rows["deposit"]}/link`);
  await expect(whoIs(page)).toHaveText(/^Who is this\?/);
  await expect(whoIs(page).getByRole("button", { name: /as a new person/ })).toHaveCount(0);
  await expect(page.getByTestId("link-problem")).toContainText("Who is this?");
  // X1: and no purchase list until you say who sent it.
  await expect(page.getByTestId("purchases")).toHaveCount(0);
});

test("X1 X3 X8 the Mobile deposit's card: What's this $500.00?, Who is this? first, no one offered, no list until you say who", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["deposit"]}`);
  await expect(card(page).getByRole("heading", { level: 2 })).toHaveText("Mobile deposit");
  await expect(page.getByTestId("whats-this")).toHaveText("What's this $500.00?");
  await expect(whoIs(page)).toHaveText(/^Who is this\?/);
  await expect(whoIs(page).getByRole("button", { name: /as a new person/ })).toHaveCount(0);
  await expect(card(page)).not.toContainText("pay you back for");
  await expect(page.getByTestId("purchase")).toHaveCount(0);
  // X8: the deposit is a Payback waiting to be linked, as Activity lists it: the main button asks who sent it, and
  // Income or a gift is one side button.
  await expect(main(page)).toHaveText(/^Who is this\?/);
  await expect(page.getByRole("button", { name: /^Income or a gift/ })).toHaveCount(1);
  await sentBy(page, "Sam Park");
  await expect(card(page)).toContainText("Is this Sam paying you back?");
  await expect(page.getByTestId("whats-this")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Income or a gift/ })).toHaveCount(1);
  await expect(main(page)).toHaveText(/^Link · Next/);
});

test("N10 What's owed follows who sent it: another person shows their own shares and what they owed before Tab, never the matched sender's", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  const tacos = page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" });
  await expect(tacos).toContainText("Alex owes $40.00");
  await expect(page.getByTestId("purchase").filter({ hasText: "What Alex owed before Tab" })).toContainText("$40.00");
  await sentBy(page, "Sam Park");
  await expect(page.getByRole("heading", { name: "Something Sam already owes you for" })).toBeVisible();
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
  await sentBy(page, "Alex Chen");
  await carbone.getByRole("checkbox").click();
  await expect(page.getByRole("alert").filter({ hasText: "has a refund, and Alex owes nothing on it" })).toBeVisible();
  await expect(carbone.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  // Refund is its own sheet (Refund of which charge, P4), so the note never shows there.
  await expect(page.getByRole("link", { name: "Refund" })).toHaveAttribute("href", /\/refund\?back=/);
  // The note follows who sent it: Sam owes on it, so it goes.
  await sentBy(page, "Sam Park");
  await expect(page.getByRole("alert").filter({ hasText: "Alex owes nothing" })).toHaveCount(0);
  // Someone new owes nothing on it, and it says so by name.
  await sentBy(page, "Riley Stone", { isNew: true });
  await carbone.getByRole("checkbox").click();
  await expect(page.getByRole("alert").filter({ hasText: "has a refund, and Riley owes nothing on it" })).toBeVisible();
});


test("N12 a person's page starts with their money in that's waiting to link, newest first, each with Link; linking one from their page takes it off", async ({ page, december }, testInfo) => {
  // Jordan's only money in is his gift, marked not a payback: nothing waits, so nothing shows (no amber).
  await open(page, `/people/${december.people["jordan"]}`);
  await expect(page.getByTestId("person-card")).toBeVisible();
  await expect(page.getByTestId("person-waiting")).toHaveCount(0);

  // Sam's $70.00 Venmo isn't linked yet.
  await open(page, `/people/${december.people["sam"]}`);
  const waiting = page.getByTestId("waiting-payment");
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText(/\$70\.00 from Sam, Jan 2/);
  await expect(waiting).toContainText("Venmo");
  // It comes before the big number; the sum line under it is gone (the tiles say each part).
  const top = async (testId: string) => (await page.getByTestId(testId).boundingBox())?.y ?? 0;
  expect(await top("person-waiting")).toBeLessThan(await top("person-card"));
  await expect(page.getByTestId("card-sum")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "person-waiting", { fullPage: false });
  // Link goes where Link goes for that payment anywhere: its To review card, or the Link sheet.
  await waiting.getByRole("link", { name: /^Link the \$70\.00 from Sam, Jan 2/ }).click();
  await page.waitForURL((url) => `${url.pathname}${url.search}`.includes(december.rows["venmo-sam-jan2"] ?? "?"));

  // Alex: several waiting. Link his $40.00 Venmo from his page: it says what it linked, and it's no longer waiting.
  await open(page, `/people/${december.people["alex"]}`);
  const before = await waiting.count();
  expect(before).toBeGreaterThan(1);
  await expect(waiting.filter({ hasText: "$40.00 from Alex, Dec 17" })).toHaveCount(1);
  await page.getByRole("button", { name: "Paid me back" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Alex Chen.*\$40\.00$/ }).click();
  await saved(page, "Linked $40.00 from Alex");
  await expect(waiting).toHaveCount(before - 1);
  await expect(waiting.filter({ hasText: "$40.00 from Alex, Dec 17" })).toHaveCount(0);
});

test("N13 Paid me back another way: starts at what they owe, follows the shares you tick; Zelle is its own How, and Edit opens on it", async ({ page, december }, testInfo) => {
  await open(page, `/people/${december.people["alex"]}`);
  const owes = (await page.getByTestId("card-owes-you").locator("dd").innerText()).split("\n")[0]?.replace(/[$,]/g, "") ?? "";
  await page.getByRole("button", { name: "Paid me back" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Another way" }).click();
  await expect(dialog.getByLabel("Amount")).toHaveValue(owes);
  // Tick one share: the amount is what that share has open.
  const share = dialog.getByRole("checkbox").first();
  // N14 his debt from before Tab, named as a label (the same words as To review's card), never "they".
  await expect(share).toContainText("What Alex owed before Tab");
  const open1 = (await share.innerText()).match(/\$([\d,]+\.\d\d)/)?.[1]?.replace(/,/g, "") ?? "";
  await share.click();
  await expect(dialog.getByLabel("Amount")).toHaveValue(open1);
  // Untick: back to all they owe.
  await share.click();
  await expect(dialog.getByLabel("Amount")).toHaveValue(owes);
  await dialog.getByRole("radio", { name: "Zelle" }).click();
  await expect(dialog.getByText("A Zelle into an account you connected shows up by itself: link that instead.")).toBeVisible();
  await dialog.getByLabel("Amount").fill("10");
  await screenshot(page, testInfo, "person-another-way", { fullPage: false });
  await dialog.getByRole("button", { name: "Record Zelle" }).click();
  await saved(page, "Paid by Zelle · $10.00");
  await openPaidBack(page);
  const item = page.getByTestId("person-item").filter({ hasText: "Paid by Zelle" });
  await expect(item).toContainText("Paid by Zelle · $10.00");
  await item.getByRole("button", { name: "Edit" }).click();
  await expect(dialog.getByRole("radio", { name: "Zelle" })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByLabel("Amount")).toHaveValue("10.00");
});

test("N18 I covered it from a person's page: a part covers their oldest share first, the card's On me shows it, one Undo; ticking follows the amount; before Tab stays", async ({ page, december }, testInfo) => {
  // Sam owes $100.00: Ticketmaster (Dec 2) $70.00 and Carbone (Dec 6) $30.00.
  await open(page, `/people/${december.people["sam"]}`);
  await page.getByRole("button", { name: "I covered it" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "You're covering Sam" })).toBeVisible();
  // Not a payback: the sheet never says they paid you.
  await expect(dialog).not.toContainText(/paid you/i);
  await expect(dialog.getByLabel("Amount")).toHaveValue("100.00");
  await expect(dialog.getByTestId("cover-footer")).toHaveText("$100.00 moves into your spend · Sam owes you $0.00 after");
  // Ticking a share starts the amount at what it has open.
  await dialog.getByRole("checkbox", { name: /Carbone/ }).click();
  await expect(dialog.getByLabel("Amount")).toHaveValue("30.00");
  await dialog.getByRole("checkbox", { name: /Carbone/ }).click();
  // More than they owe on purchases says so before you save.
  await dialog.getByLabel("Amount").fill("100.01");
  await expect(dialog.getByTestId("cover-footer")).toHaveText("That's $0.01 more than their shares have open");
  // A part: $50.00 of Ticketmaster, the oldest.
  await dialog.getByLabel("Amount").fill("50");
  await expect(dialog.getByTestId("cover-footer")).toHaveText("$50.00 moves into your spend · Sam owes you $50.00 after");
  await screenshot(page, testInfo, "person-covered-it", { fullPage: false });
  await dialog.getByRole("button", { name: "Save" }).click();
  await saved(page, "You covered $50.00 for Sam");
  await expect(page.getByTestId("card-on-me")).toContainText("$50.00");
  await expect(page.getByTestId("card-owes-you")).toContainText("$50.00");
  await expect(page.getByTestId("person-open").getByTestId("person-item").filter({ hasText: "Ticketmaster" })).toContainText("$20.00 of $70.00 open");
  await expect(page.getByTestId("person-open").getByTestId("person-item").filter({ hasText: "Carbone" })).toContainText("$30.00 open");
  // One Undo takes all of it back (the page's notice passes after 5 seconds, so it's tapped first).
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  await expect(page.getByTestId("card-on-me")).toContainText("$0.00");
  await expect(page.getByTestId("card-owes-you")).toContainText("$100.00");
  // Covered again, it's On me in their history, never a payback.
  await page.getByRole("button", { name: "I covered it" }).click();
  await dialog.getByLabel("Amount").fill("50");
  await dialog.getByRole("button", { name: "Save" }).click();
  await saved(page, "You covered $50.00 for Sam");
  await openPaidBack(page);
  await expect(page.getByTestId("person-item").filter({ hasText: "On me" })).toContainText("for Ticketmaster");

  // Alex owes $40.00 on Los Tacos and $40.00 from before Tab: only Los Tacos can be on you.
  await open(page, `/people/${december.people["alex"]}`);
  await page.getByRole("button", { name: "I covered it" }).click();
  await expect(dialog.getByLabel("Amount")).toHaveValue("40.00");
  await expect(dialog).toContainText("What Alex owed before Tab ($40.00) stays");
  await dialog.getByRole("button", { name: "Save" }).click();
  await saved(page, "You covered $40.00 for Alex");
  await expect(page.getByTestId("card-owes-you")).toContainText("$40.00");
  // Nothing on a purchase left: the button goes.
  await expect(page.getByRole("button", { name: "I covered it" })).toHaveCount(0);
  await expectFitsWidth(page);
});
