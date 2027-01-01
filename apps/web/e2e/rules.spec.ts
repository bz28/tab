import type { Page } from "@playwright/test";

import type { DecemberIds } from "./december";
import { expect, expectFitsWidth, expectOneMoneyFormat, runDecember, screenshot, test } from "./december";

/**
 * Payee rules, clicked end to end at phone and laptop size (RU18–RU23): the offer after a type change, the preview,
 * "Rule made" with Undo and "by rule" on rows, a new payment a rule answered (Edit rule, Not this time), Rules under
 * Accounts & settings, and a rule's page. Made-up Kalshi payments on the made-up December (`--kalshi`).
 */
test.describe.configure({ timeout: 150_000 });

async function withKalshi(email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--kalshi");
  return JSON.parse(stdout) as DecemberIds;
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const notice = (page: Page) => page.getByTestId("row-notice").getByRole("status");
const offer = (page: Page) => page.getByTestId("rule-offer");
const typeRadio = (page: Page, type: string) => page.getByRole("radiogroup", { name: "Type" }).getByRole("radio", { name: type, exact: true });
/** To review's count, as Home's bar says it. */
async function toReviewCount(page: Page): Promise<number> {
  await open(page, "/");
  const bar = page.getByTestId("to-review");
  return (await bar.count()) === 0 ? 0 : Number((await bar.innerText()).replace(/,/g, ""));
}

/** Tap Transfer on the Dec 29 Kalshi and answer the offer: every Kalshi payment. */
async function makeKalshiRule(page: Page, ids: DecemberIds) {
  await open(page, `/activity/${ids.rows["kalshi-dec29"]}`);
  await typeRadio(page, "Transfer").click();
  await expect(offer(page).getByTestId("rule-offer-count")).toHaveText("6 past payments");
  await offer(page).getByRole("button", { name: "Every Kalshi payment" }).click();
  await expect(notice(page)).toContainText("Rule made · 6 Kalshi payments are now Transfers");
}

test("RU18 after a type change: Do this for every Kalshi payment?, Just this one, and Every Kalshi payment with Undo", async ({ page, workerEmail }, testInfo) => {
  const ids = await withKalshi(workerEmail);
  await open(page, `/activity/${ids.rows["kalshi-dec29"]}`);
  await typeRadio(page, "Transfer").click();
  await expect(offer(page)).toBeVisible();
  await expect(offer(page).getByRole("heading", { name: "Do this for every Kalshi payment?" })).toBeVisible();
  // Six past payments change (the two you changed yourself stay), and every new one from now on.
  await expect(offer(page).getByTestId("rule-offer-count")).toHaveText("6 past payments");
  await expect(offer(page).getByTestId("rule-offer-kept")).toHaveText("2 you changed yourself stay as they are");
  await expect(offer(page).getByRole("switch", { name: "Only Chase Checking ··0193" })).toHaveAttribute("aria-checked", "false");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "rule-offer", { fullPage: false });
  // It sits in the page under the change, covering nothing: the change's Saved · Undo is where it always is, and an
  // Undo of the change takes the offer away with it.
  await expect(notice(page)).toContainText("Saved");
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(offer(page)).toHaveCount(0);
  await expect(typeRadio(page, "Spending")).toHaveAttribute("aria-checked", "true");
  await typeRadio(page, "Transfer").click();
  await expect(offer(page).getByTestId("rule-offer-count")).toHaveText("6 past payments");
  // Just this one: the offer goes, and the one change stands.
  await offer(page).getByRole("button", { name: "Just this one" }).click();
  await expect(offer(page)).toHaveCount(0);
  await expect(typeRadio(page, "Transfer")).toHaveAttribute("aria-checked", "true");

  // Again, on the payout: Only Chase Checking, then every Kalshi payment.
  await open(page, `/activity/${ids.rows["kalshi-dec17"]}`);
  await typeRadio(page, "Transfer").click();
  await offer(page).getByRole("switch", { name: /Only Chase Checking/ }).click();
  await expect(offer(page).getByRole("switch", { name: /Only Chase Checking/ })).toHaveAttribute("aria-checked", "true");
  // The Dec 29 Kalshi is yours now (Just this one): it stays.
  await expect(offer(page).getByTestId("rule-offer-count")).toHaveText("5 past payments");
  await offer(page).getByRole("button", { name: "Every Kalshi payment" }).click();
  await expect(notice(page)).toContainText("Rule made · 5 Kalshi payments are now Transfers");
  await expect(page.getByTestId("rule-note")).toContainText("Kalshi → Transfer");
  // Activity says "by rule" on each.
  await open(page, "/activity");
  await expect(page.locator(`[data-row-id="${ids.rows["kalshi-payout-dec29"]}"]`).getByTestId("by-rule").filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(`[data-row-id="${ids.rows["kalshi-dec29"]}"]`).getByTestId("by-rule")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "rule-activity", { fullPage: false });
});

test("RU19 See them: the preview lists what changes, from → to, and what you changed yourself stays; Apply makes the rule", async ({ page, workerEmail }, testInfo) => {
  const ids = await withKalshi(workerEmail);
  await open(page, `/activity/${ids.rows["kalshi-dec29"]}`);
  await typeRadio(page, "Transfer").click();
  await offer(page).getByRole("link", { name: "See them" }).click();
  await page.waitForURL(/\/rule\?/);
  await expect(page.getByRole("heading", { level: 1, name: "Kalshi → Transfer" })).toBeVisible();
  await expect(page.getByText("These 6 change now. New Kalshi payments follow the rule.")).toBeVisible();
  const rows = page.getByTestId("rule-preview-row");
  await expect(rows).toHaveCount(5);
  // Newest first: the Dec 29 payout (Income as the bank had it) and purchase, then Dec 17's.
  await expect(rows.filter({ hasText: "Dec 29 · Income → Transfer" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Spending → Transfer" })).toHaveCount(3);
  await expect(page.getByRole("button", { name: "+ 1 more" })).toBeVisible();
  await expect(page.getByTestId("rule-preview-kept")).toContainText("2 you changed yourself stay as they are");
  await expect(page.getByTestId("rule-preview-kept")).toContainText("split with Alex");
  await expect(page.getByTestId("rule-preview-kept")).toContainText("you set Gifts");
  await expectFitsWidth(page);
  await expectOneMoneyFormat(page);
  await screenshot(page, testInfo, "rule-preview");
  await page.getByRole("button", { name: "+ 1 more" }).click();
  await expect(rows).toHaveCount(6);
  await page.getByRole("button", { name: "Apply to 6 and new ones" }).click();
  await page.waitForURL((url) => url.pathname === `/activity/${ids.rows["kalshi-dec29"]}`);
  await expect(notice(page)).toContainText("Rule made");
  await expect(page.getByTestId("rule-note")).toContainText("Kalshi → Transfer");
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(notice(page)).toContainText("Undone");
  await expect(page.getByTestId("rule-note")).toHaveCount(0);
});

test("RU20 To review's count drops by the rule's rows, and a payment a rule answered says so: Edit rule, Not this time", async ({ page, workerEmail }, testInfo) => {
  const ids = await withKalshi(workerEmail);
  const before = await toReviewCount(page);
  await makeKalshiRule(page, ids);
  // The Dec 29 Kalshi you answered, and the Dec 17 one the rule answered: both out of To review.
  expect(await toReviewCount(page)).toBe(before - 2);

  await open(page, `/activity/${ids.rows["kalshi-dec17"]}`);
  const note = page.getByTestId("rule-note");
  await expect(note).toContainText("Kalshi → Transfer");
  await expect(note).toContainText("Answered by your rule, so it skipped To review.");
  await expect(page.getByTestId("rule-yours")).toBeVisible();
  await expect(page.getByTestId("rule-history")).toHaveText("Type set to Transfer by your Kalshi rule");
  await expect(typeRadio(page, "Transfer")).toHaveAttribute("aria-checked", "true");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "rule-answered", { fullPage: false });
  // Not this time: yours, as it was without the rule, and back in To review.
  await note.getByRole("button", { name: "Not this time" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(note).toHaveCount(0);
  await expect(typeRadio(page, "Spending")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("link", { name: "Review it" })).toBeVisible();
  expect(await toReviewCount(page)).toBe(before - 1);
  // Edit rule opens the rule's page, and comes back.
  await open(page, `/activity/${ids.rows["kalshi-payout-dec12"]}`);
  await page.getByTestId("rule-note").getByRole("link", { name: "Edit rule" }).click();
  await page.waitForURL(/\/accounts\/rules\//);
  await expect(page.getByRole("heading", { level: 1, name: "Kalshi" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await page.waitForURL((url) => url.pathname === `/activity/${ids.rows["kalshi-payout-dec12"]}`);
});

test("RU21 Rules under Accounts & settings: each rule, what it sets, where, how many payments", async ({ page, workerEmail }, testInfo) => {
  const ids = await withKalshi(workerEmail);
  await open(page, "/accounts/rules");
  await expect(page.getByTestId("rules-empty")).toBeVisible();
  await makeKalshiRule(page, ids);
  await open(page, "/accounts");
  await page.getByRole("link", { name: /^Rules/ }).click();
  await page.waitForURL(/\/accounts\/rules$/);
  const row = page.getByTestId("rule-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Kalshi");
  await expect(row).toContainText("Type → Transfer");
  await expect(row).toContainText("Any account · 6 payments");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "rules-list");
});

test("RU22 a rule's page: change what it sets and where, Save with Undo; Delete puts its payments back, Undo brings it back", async ({ page, workerEmail }, testInfo) => {
  const ids = await withKalshi(workerEmail);
  await makeKalshiRule(page, ids);
  await open(page, "/accounts/rules");
  await page.getByTestId("rule-row").click();
  await page.waitForURL(/\/accounts\/rules\/.+/);
  await expect(page.getByTestId("rule-payee")).toHaveText("Kalshi");
  await expect(page.getByTestId("rule-answers")).toHaveText("Applies to 6 payments");
  await page.getByRole("button", { name: /See them/ }).click();
  await expect(page.getByTestId("rule-payments").getByRole("link")).toHaveCount(6);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "rule-page");

  await page.getByLabel("Category").selectOption({ label: "Entertainment" });
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(notice(page)).toContainText("Saved");
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(notice(page)).toContainText("Undone");
  await expect(page.getByLabel("Category")).toHaveValue("");

  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page.getByTestId("rule-gone")).toBeVisible();
  await expect(notice(page)).toContainText("Saved");
  // Back to what they'd be without it: the Dec 17 Kalshi is Spending again.
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("rule-payee")).toHaveText("Kalshi");
  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page.getByTestId("rule-gone")).toBeVisible();
  await open(page, `/activity/${ids.rows["kalshi-dec17"]}`);
  await expect(typeRadio(page, "Spending")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("rule-note")).toHaveCount(0);
});
