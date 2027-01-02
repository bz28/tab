import type { Page } from "@playwright/test";

import { addRows } from "./seed-accounts";
import { expect, expectFitsWidth, screenshot, test, openPaidBack } from "./december";

/**
 * Undoing a link, from wherever it shows (O5–O9), at phone and laptop size on a fresh made-up December. Fake data:
 * Pietro's Pizzeria −$60.00 on the card, and a Venmo +$20.00 from Sam Park that said it paid for it ("What did Sam pay
 * you back for?"), which put Sam on Pietro's. Unlinking that asks whether Sam was in it; a plain link just comes off.
 */
test.describe.configure({ timeout: 120_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();
const question = (page: Page) => page.getByTestId("unlink-question");

/** Pietro's and Sam's Venmo, and Sam's payback for it saved through the Link sheet, as you'd do it. */
async function samPaidForPietros(page: Page) {
  const [pietros, venmo] = await addRows(page, [
    { account: "Chase Sapphire", amount: -6000, name: "Pietro's Pizzeria", date: "2026-12-20" },
    { account: "Venmo", amount: 2000, name: "Sam Park", date: "2026-12-22" },
  ]);
  if (!pietros || !venmo) throw new Error("rows missing");
  await open(page, `/activity/${venmo}/link`);
  await expect(page.getByRole("heading", { level: 1, name: "What was Sam's $20.00 for?" })).toBeVisible();
  await page.getByTestId("purchase").filter({ hasText: "Pietro's Pizzeria" }).getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Pietro's Pizzeria")).toHaveValue("20.00");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await saved(page, /Sam paid you back \$20\.00 for Pietro's Pizzeria/);
  return { pietros, venmo };
}

/** Pietro's shares as its screen lists them: "Name $x.xx" each. */
async function shares(page: Page, pietros: string) {
  await open(page, `/activity/${pietros}`);
  return (await page.getByTestId("share").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
}

test("O5 a payment's screen lists each link with Unlink: Sam wasn't in Pietro's takes him off it in one change, and one Undo brings both back", async ({ page }, testInfo) => {
  const { pietros, venmo } = await samPaidForPietros(page);
  await open(page, `/activity/${venmo}`);
  const link = page.getByTestId("linked-to");
  await expect(link).toHaveCount(1);
  await expect(link).toContainText("Pietro's Pizzeria");
  await expect(link).toContainText("Sam Park's share");
  await expect(link).toContainText("$20.00");
  await link.getByRole("button", { name: /^Unlink/ }).click();
  await expect(question(page)).toContainText("This payment put Sam on Pietro's Pizzeria. Was Sam in it?");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "unlink-question");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "unlink-question-night");
  await page.emulateMedia({ colorScheme: "light" });
  await question(page).getByRole("button", { name: "Sam wasn't in this: remove Sam from Pietro's Pizzeria too" }).click();
  await saved(page, "Saved");
  await expect(page.getByTestId("linked-to")).toHaveCount(0);
  await expect(page.getByText("Not linked yet")).toBeVisible();
  await screenshot(page, testInfo, "unlink-removed");
  // One Undo: Sam's share and its link are back.
  await page.getByTestId("row-notice").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  await expect(page.getByTestId("linked-to")).toContainText("Pietro's Pizzeria");
  expect(await shares(page, pietros)).toEqual([expect.stringMatching(/You \$40\.00$/), expect.stringMatching(/Sam Park Paid back \$20\.00/)]);
  // Taken off again, Pietro's is yours alone.
  await open(page, `/activity/${venmo}`);
  await page.getByTestId("linked-to").getByRole("button", { name: /^Unlink/ }).click();
  await question(page).getByRole("button", { name: /^Sam wasn't in this/ }).click();
  await saved(page, "Saved");
  expect(await shares(page, pietros)).toEqual([expect.stringMatching(/You \$60\.00$/)]);
});

test("O6 a purchase's screen shows what paid each share back, with Unlink: Just unlink keeps Sam on it, owing", async ({ page }, testInfo) => {
  const { pietros, venmo } = await samPaidForPietros(page);
  await open(page, `/activity/${pietros}`);
  const sam = page.locator('[data-testid="share"]').filter({ hasText: "Sam Park" });
  const paidBy = sam.getByTestId("paid-back-by");
  await expect(paidBy).toContainText("Paid back by");
  await expect(paidBy).toContainText("Sam Park · Venmo");
  await expect(paidBy).toContainText("$20.00");
  await expect(paidBy.getByRole("link")).toHaveAttribute("href", `/activity/${venmo}`);
  // The day is whole on a phone, on its own line: never cut off (walk-through).
  const day = paidBy.getByTestId("paid-back-day");
  await expect(day).toHaveText("Tue, Dec 22");
  expect(await day.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "unlink-purchase");
  await paidBy.getByRole("button", { name: /^Unlink/ }).click();
  await question(page).getByRole("button", { name: "Just unlink: Sam still owes $20.00" }).click();
  await saved(page, "Saved");
  await expect(sam.getByTestId("share-status")).toHaveText("Owes $20.00");
  await expect(sam.getByTestId("paid-back-by")).toHaveCount(0);
  // It's simply Sam's share now: linking and unlinking it again asks nothing.
  await open(page, `/activity/${venmo}/link`);
  await page.getByTestId("purchase").filter({ hasText: "Pietro's Pizzeria" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: /^Save$/ }).click();
  await saved(page, /Sam paid you back \$20\.00/);
  await open(page, `/activity/${pietros}`);
  await sam.getByTestId("paid-back-by").getByRole("button", { name: /^Unlink/ }).click();
  await saved(page, "Saved");
  await expect(question(page)).toHaveCount(0);
  await expect(sam.getByTestId("share-status")).toHaveText("Owes $20.00");
});

test("O7 a person's page shows what each payment from them is linked to, with Unlink; a link that didn't make the share comes off at once", async ({ page, december }, testInfo) => {
  await samPaidForPietros(page);
  // Alex's $70 Venmo paid his Ticketmaster share: an ordinary link.
  await open(page, `/people/${december.people["alex"]}`);
  await openPaidBack(page);
  const tickets = page.locator('[data-testid="person-item"][data-kind="link"]').filter({ hasText: "linked to Ticketmaster" });
  await expect(tickets).toHaveCount(1);
  await expectFitsWidth(page);
  await tickets.getByRole("button", { name: /^Unlink/ }).click();
  await expect(question(page)).toHaveCount(0);
  await saved(page, /Unlinked Alex Chen's \$70\.00/);
  await expect(page.locator('[data-testid="person-item"][data-kind="link"]').filter({ hasText: "linked to Ticketmaster" })).toHaveCount(0);
  // Sam's page: his Venmo, linked to Pietro's, asks.
  await open(page, `/people/${december.people["sam"]}`);
  await openPaidBack(page);
  const line = page.locator('[data-testid="person-item"][data-kind="link"]').filter({ hasText: "linked to Pietro's Pizzeria" });
  await line.getByRole("button", { name: /^Unlink/ }).click();
  await expect(question(page)).toBeVisible();
  await screenshot(page, testInfo, "unlink-person");
  await question(page).getByRole("button", { name: /^Sam wasn't in this/ }).click();
  await saved(page, "Unlinked, and Sam is off Pietro's Pizzeria");
  await expect(page.locator('[data-testid="person-item"]').filter({ hasText: "Pietro's Pizzeria" })).toHaveCount(0);
  // Undo, right there.
  await page.getByTestId("row-notice").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  await expect(page.locator('[data-testid="person-item"][data-kind="link"]').filter({ hasText: "linked to Pietro's Pizzeria" })).toHaveCount(1);
  // The page's one notice goes after 5 seconds, as the row screen's does, so it never stays over the history's last line.
  await expect(page.getByTestId("row-notice")).not.toContainText("Undone", { timeout: 8000 });
  // Taking Sam off Pietro's left him nothing settled, so the fold went; Undo brought it back, folded.
  await openPaidBack(page);
  await page.locator('[data-testid="person-item"]').last().scrollIntoViewIfNeeded();
  await page.locator('[data-testid="person-item"]').last().getByRole("button").or(page.locator('[data-testid="person-item"]').last().getByRole("link")).first().click({ trial: true });
});

test("O8 making Sam's Venmo Income says what happens to its link first, and does it in the same change", async ({ page }, testInfo) => {
  const { pietros, venmo } = await samPaidForPietros(page);
  await open(page, `/activity/${venmo}`);
  await page.getByRole("radiogroup", { name: "Type" }).getByRole("radio", { name: "Income" }).click();
  const panel = page.getByTestId("links-off");
  await expect(panel).toContainText("Making it Income takes its link off. That share is owed again:");
  await expect(panel).toContainText("Sam Park · Pietro's Pizzeria");
  await expect(panel).toContainText("This payment put Sam on Pietro's Pizzeria.");
  // Nothing saved yet.
  await expect(page.getByRole("radio", { name: "Payback" })).toHaveAttribute("aria-checked", "true");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "unlink-retype");
  await panel.getByRole("button", { name: "Make it Income and remove Sam from Pietro's Pizzeria" }).click();
  await saved(page, "Saved");
  await expect(page.getByRole("radio", { name: "Income" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("linked-to")).toHaveCount(0);
  // The only link was taken back with its share, so nothing is left to flag.
  await expect(page.getByText(/no longer linked/)).toHaveCount(0);
  expect(await shares(page, pietros)).toEqual([expect.stringMatching(/You \$60\.00$/)]);
});

test("O9 Keep Sam on it: Income takes only the link off, and Sam owes his share; Keep it a Payback changes nothing", async ({ page }) => {
  const { pietros, venmo } = await samPaidForPietros(page);
  await open(page, `/activity/${venmo}`);
  await page.getByRole("radio", { name: "Transfer" }).click();
  await page.getByTestId("links-off").getByRole("button", { name: "Keep it a Payback" }).click();
  await expect(page.getByTestId("links-off")).toHaveCount(0);
  await expect(page.getByTestId("linked-to")).toHaveCount(1);
  await page.getByRole("radio", { name: "Income" }).click();
  await page.getByTestId("links-off").getByRole("button", { name: "Make it Income: they still owe" }).click();
  await saved(page, "Saved");
  expect(await shares(page, pietros)).toEqual([expect.stringMatching(/You \$40\.00$/), expect.stringMatching(/Sam Park Owes \$20\.00/)]);
});

test("O10 a split, paid-back purchase made a Transfer says first whose shares go and which payback comes loose; the payment's history and the person's page name it", async ({ page, december }, testInfo) => {
  const tickets = december.rows["tickets"];
  await open(page, `/activity/${tickets}`);
  await page.getByRole("radio", { name: "Transfer" }).click();
  const panel = page.getByTestId("links-off");
  await expect(panel).toContainText("Making it a transfer means nobody owes you for Ticketmaster: Alex Chen's $70.00 and Sam Park's $70.00 shares go.");
  await expect(panel).toContainText("What paid them back comes loose, to link again:");
  await expect(panel).toContainText("Alex Chen · Alex Chen");
  // Nothing saved yet.
  await expect(page.getByRole("radio", { name: "Spending" })).toHaveAttribute("aria-checked", "true");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "unlink/retype-purchase");
  await panel.getByRole("button", { name: "Make it a transfer" }).click();
  await saved(page, "Saved");
  await expect(page.getByTestId("history-entry").first()).toContainText("Transfer, Alex Chen's $70.00 link came loose");
  // Alex's Venmo: its history names Ticketmaster, and the flag says where to link it again.
  await open(page, `/activity/${december.rows["venmo-alex-tickets"]}`);
  await expect(page.getByTestId("history-entry").filter({ hasText: "Ticketmaster · Type" })).toContainText("Alex Chen's $70.00 link came loose");
  // Alex's page says it too, never a quiet "settled".
  await open(page, `/people/${december.people["alex"]}`);
  await expect(page.getByTestId("person-loose")).toContainText("Alex Chen's $70.00 payback is no longer linked: the share it paid (Ticketmaster) changed");
  await expect(page.getByTestId("person-loose").getByRole("link", { name: "Relink it" })).toBeVisible();
  await screenshot(page, testInfo, "unlink/person-loose");
});

test("O11 a linked payback made a Refund asks first, and its answer goes on to the charge", async ({ page }) => {
  const { pietros, venmo } = await samPaidForPietros(page);
  await open(page, `/activity/${venmo}`);
  await page.getByRole("radio", { name: "Refund" }).click();
  const panel = page.getByTestId("links-off");
  await expect(panel).toContainText("Making it a refund takes its link off.");
  await panel.getByRole("button", { name: "Remove Sam from Pietro's Pizzeria, then pick the charge" }).click();
  await expect(page).toHaveURL(/\/refund\?.*take=shares/);
  await page.getByTestId("pick-row").filter({ hasText: "Ticketmaster" }).first().click();
  await saved(page, /Refund of Ticketmaster/);
  expect(await shares(page, pietros)).toEqual([expect.stringMatching(/You \$60\.00$/)]);
});
