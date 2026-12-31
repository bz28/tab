import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, isPhone, screenshot, test } from "./december";

/**
 * Editing a row, clicked end to end on a fresh made-up December at phone and
 * laptop size (section P of docs/test_cases.md): a refund picked with its
 * charge and explained on every share, a paired transfer and its Unpair, a
 * pair made by hand, the same "Saved · Undo" on every edit, Paid in cash and
 * On me in reach on each share, statuses that never call on me paid back, and
 * the share sheet's Save.
 */

test.describe.configure({ timeout: 150_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** The row screen's notice, once a save is back: "Saved" with Undo. */
const notice = (page: Page) => page.getByTestId("row-notice").getByRole("status");
const share = (page: Page, person: string) => page.locator(`[data-testid="share"][data-person="${person}"]`);
const typeRadio = (page: Page, type: string) => page.getByRole("radiogroup", { name: "Type" }).getByRole("radio", { name: type, exact: true });

test("P9 every edit on the row screen says Saved, with Undo that puts it back", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["whole-foods"]}`);
  // A category.
  await page.getByRole("button", { name: /Groceries|No category/ }).first().click();
  await page.getByRole("option", { name: "Gifts" }).click();
  await expect(notice(page)).toContainText("Saved");
  await screenshot(page, testInfo, "row-saved-notice", { fullPage: false });
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(notice(page)).toContainText("Undone");
  await expect(page.getByRole("button", { name: /Groceries|No category/ }).first()).toBeVisible();
  // A type.
  await typeRadio(page, "Transfer").click();
  await expect(notice(page)).toContainText("Saved");
  await expect(typeRadio(page, "Transfer")).toHaveAttribute("aria-checked", "true");
  // A note, saved when you leave the field.
  await typeRadio(page, "Spending").click();
  await page.getByLabel("Note").fill("the big shop");
  await page.getByLabel("Note").blur();
  await expect(notice(page)).toContainText("Saved");
  await expect(notice(page).getByRole("button", { name: "Undo" })).toBeVisible();
});

test("P4 Refund is a type you pick: it asks which charge, from a plain list, and the row says what it refunds", async ({ page, december }, testInfo) => {
  const refund = december.rows["carbone-refund"];
  await open(page, `/activity/${refund}`);
  // The refund shows its type, and what it's money back from.
  await expect(typeRadio(page, "Refund")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("refund-of")).toContainText("Money back from Carbone");
  await screenshot(page, testInfo, "row-refund");
  // Pick another charge: the plain list, newest first, the current one ticked.
  await page.getByRole("link", { name: "Change the charge" }).click();
  await page.waitForURL(/\/refund/);
  await expect(page.getByRole("heading", { level: 1, name: "Refund of which charge?" })).toBeVisible();
  const picked = page.getByTestId("pick-row").filter({ hasText: "Carbone" });
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "refund-sheet");
  // Only charges from before it: Los Tacos (Dec 10) isn't one.
  await expect(page.getByTestId("pick-row").filter({ hasText: "Los Tacos No. 1" })).toHaveCount(0);
  const wholeFoods = page.getByTestId("pick-row").filter({ hasText: "Whole Foods" }).first();
  await wholeFoods.click();
  await expect(page.getByRole("status").filter({ hasText: "Refund of Whole Foods" })).toBeVisible();
  await expect(wholeFoods).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(picked).toHaveAttribute("aria-pressed", "true");

  // Money in that isn't a refund yet: tap Refund, pick the charge.
  await open(page, `/activity/${december.rows["venmo-alex-40"]}`);
  await typeRadio(page, "Refund").click();
  await page.waitForURL(/\/refund/);
  await page.getByTestId("pick-row").filter({ hasText: "Los Tacos No. 1" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Refund of Los Tacos No. 1" })).toBeVisible();
  await open(page, `/activity/${december.rows["venmo-alex-40"]}`);
  await expect(typeRadio(page, "Refund")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("refund-of")).toContainText("Money back from Los Tacos No. 1");
});

test("P5 a refunded charge says it, and each share reads less its part of the refund", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["carbone"]}`);
  await expect(page.getByTestId("refunded")).toContainText("Refunded $40.00 · Carbone refund");
  await expect(share(page, december.people["sam"] ?? "").getByTestId("share-refund")).toHaveText("$50.00 − $20.00 refund = owes $30.00");
  await expect(share(page, "me").getByTestId("share-refund")).toHaveText("$50.00 − $20.00 refund = $30.00 your spend");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "row-refunded-charge");
});

test("P6 P8 a paired transfer shows its pair with Unpair; changing its type explains and unpairs in the same step", async ({ page, december }, testInfo) => {
  const out = december.rows["card-payment-out"];
  await open(page, `/activity/${out}`);
  await expect(page.getByRole("link", { name: /Payment thank you/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Not the same money: unpair" })).toBeVisible();
  await screenshot(page, testInfo, "row-paired");
  // Spending: it says why first, and offers to unpair in the same step.
  await typeRadio(page, "Spending").click();
  await expect(page.getByTestId("unpair-to-retype")).toContainText("This is paired with Payment thank you as the same money");
  await screenshot(page, testInfo, "row-paired-retype");
  await page.getByRole("button", { name: "Keep it paired" }).click();
  await expect(page.getByTestId("unpair-to-retype")).toHaveCount(0);
  await expect(typeRadio(page, "Transfer")).toHaveAttribute("aria-checked", "true");
  await typeRadio(page, "Spending").click();
  await page.getByRole("button", { name: "Unpair and make it Spending" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(typeRadio(page, "Spending")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "Not the same money: unpair" })).toHaveCount(0);
  // One Undo puts back both: the type and the pair.
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(typeRadio(page, "Transfer")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "Not the same money: unpair" })).toBeVisible();
  // Unpair on its own: both count by type again (this one, by the bank's words, is Spending).
  await page.getByRole("button", { name: "Not the same money: unpair" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(page.getByRole("button", { name: "Not the same money: unpair" })).toHaveCount(0);
  await expect(typeRadio(page, "Spending")).toHaveAttribute("aria-checked", "true");
});

test("P8 Refund on a paired row asks to unpair first, then picks the charge", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["card-payment-in"]}`);
  await typeRadio(page, "Refund").click();
  await expect(page.getByTestId("unpair-to-retype")).toContainText("Making it a refund unpairs them");
  await page.getByRole("button", { name: "Unpair and pick the charge" }).click();
  await page.waitForURL(/\/refund/);
  await expect(page.getByRole("heading", { level: 1, name: "Refund of which charge?" })).toBeVisible();
});

test("P7 a transfer pairs by hand: Same money as… lists rows of the same amount; pick one", async ({ page, december }, testInfo) => {
  const out = december.rows["card-payment-out"];
  await open(page, `/activity/${out}`);
  await page.getByRole("button", { name: "Not the same money: unpair" }).click();
  await expect(notice(page)).toContainText("Saved");
  // Unpairing put it back to what the bank's words make it; make it a transfer again, then pair it by hand.
  if ((await typeRadio(page, "Transfer").getAttribute("aria-checked")) !== "true") {
    await typeRadio(page, "Transfer").click();
    await expect(typeRadio(page, "Transfer")).toHaveAttribute("aria-checked", "true");
  }
  await page.getByRole("link", { name: "Same money as…" }).click();
  await page.waitForURL(/\/pair/);
  await expect(page.getByRole("heading", { level: 1, name: "Same money as…" })).toBeVisible();
  await expect(page.getByText("Pick the payment on your other account that's this same money.")).toBeVisible();
  const choice = page.getByTestId("pick-row").filter({ hasText: "Payment thank you" });
  await expect(choice).toContainText("+$1,500.00");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "pair-sheet");
  await choice.click();
  await expect(page.getByRole("status").filter({ hasText: "Paired with Payment thank you" })).toBeVisible();
  await expect(page.getByTestId("paired-with")).toContainText("Payment thank you");
  await open(page, `/activity/${out}`);
  await expect(page.getByRole("button", { name: "Not the same money: unpair" })).toBeVisible();
});

test("P10 P11 Paid in cash and On me are on each share; on me never reads as paid back, even after undoing an older change", async ({ page, december }, testInfo) => {
  const sam = december.people["sam"] ?? "";
  const alex = december.people["alex"] ?? "";
  await open(page, `/activity/${december.rows["tickets"]}`);
  // Alex paid his $70.00 with a Venmo; Sam's is open, with the ways it ends in reach.
  await expect(share(page, alex).getByTestId("share-status")).toHaveText("Paid back");
  await expect(share(page, sam).getByTestId("share-status")).toHaveText("Owes $70.00");
  await expect(share(page, sam).getByRole("button", { name: "Sam Park paid you in cash" })).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "row-settle-buttons");
  await share(page, sam).getByRole("button", { name: "Put Sam Park's share on you" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(share(page, sam).getByTestId("share-status")).toHaveText("$70.00 on me");
  await expect(share(page, sam).getByRole("button", { name: /paid you in cash/ })).toHaveCount(0);
  // On me isn't a link: the Links section lists only Alex's Venmo.
  await expect(page.getByText("Sam Park, on me")).toHaveCount(0);

  // Split Los Tacos three ways, put Alex's share on you, then undo the older change (the split) from History.
  await open(page, `/activity/${december.rows["dinner-tacos"]}/split`);
  await page.getByRole("checkbox", { name: "Sam Park", exact: true }).click();
  await page.getByRole("button", { name: "Save split" }).click();
  await page.getByRole("status").filter({ hasText: "Split saved" }).waitFor();
  await open(page, `/activity/${december.rows["dinner-tacos"]}`);
  await share(page, alex).getByRole("button", { name: "Put Alex Chen's share on you" }).click();
  await expect(share(page, alex).getByTestId("share-status")).toHaveText("$26.67 on me");
  await page.getByRole("button", { name: /^Undo split: you \$26\.67/ }).click();
  // Back to two ways ($40.00 each): $26.67 of Alex's is on you, $13.33 still owed. On me is never "Paid back", and never a link.
  await expect(share(page, alex).getByTestId("share-status")).toHaveText("$26.67 on me · owes $13.33");
  await expect(page.getByText("Alex Chen, on me")).toHaveCount(0);
  await screenshot(page, testInfo, "row-after-undo-older");
});

test("P12 the share sheet: Save is never greyed out, says what's missing, and no payment shows under its bar", async ({ page, december }, testInfo) => {
  const alex = december.people["alex"] ?? "";
  await open(page, `/activity/${december.rows["dinner-tacos"]}`);
  await share(page, alex).getByRole("link", { name: "Link a payment" }).click();
  await page.waitForURL(/\/share\//);
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "Pick a payment" })).toBeVisible();
  // Scrolled to the end, the last payment sits above the bar, not under it.
  const last = page.getByTestId("money-in").last();
  await last.scrollIntoViewIfNeeded();
  const sheet = page.getByTestId("sheet");
  if ((await sheet.count()) > 0) {
    await sheet.locator("div.overflow-y-auto").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  } else {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  }
  const bar = await save.locator("xpath=ancestor::div[contains(@class,'sticky')]").boundingBox();
  const lastBox = await last.boundingBox();
  expect(bar && lastBox && lastBox.y + lastBox.height <= bar.y + 1, "the last payment ends above the Save bar").toBe(true);
  await screenshot(page, testInfo, "share-sheet-end", { fullPage: false });
  if (isPhone(testInfo)) await expectFitsWidth(page);
});
