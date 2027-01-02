import type { Page } from "@playwright/test";

import { confirmDrafts, draftsLanded, expect, expectFitsWidth, isPhone, screenshot, test } from "./december";
import { addRows } from "./seed-accounts";

/** Opens a screen and waits for React to take over (clicks and screenshots before that are lost or race it). */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const rows = (page: Page) => page.getByTestId("activity-row");
const row = (page: Page, id: string | undefined) => page.locator(`[data-row-id="${id}"]`);
const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search payments" });
const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const history = (page: Page) => page.getByTestId("history-entry");
/** Opens a row from the list and waits for its own screen (a trip to the server). On a laptop a click shows it beside the list first; Open opens it. */
async function openRow(page: Page, id: string | undefined, name: string) {
  await row(page, id).getByRole("link").click();
  if (!isPhone(test.info())) await page.getByTestId("row-panel").getByRole("link", { name: "Open" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** Answers every card still waiting with its plainest answer, until the summary; then confirms. */
async function draftAndConfirmAll(page: Page) {
  const summary = page.getByTestId("review-summary");
  const slot = page.getByTestId("card-slot");
  for (let i = 0; i < 40 && !(await summary.isVisible()); i++) {
    const rowId = await slot.getAttribute("data-row-id");
    const ask = page.getByTestId("tie-card").or(page.getByTestId("pending-pick-card"));
    if (await ask.isVisible()) await ask.getByRole("button", { name: "Neither" }).click();
    // Money in Tab doesn't tick for you (a list to pick from, or open shares with nothing ticked): Income or a gift,
    // or, on money partly linked already, Keep what's left as income (AA1: money left stays until linked or kept).
    else if ((await page.getByTestId("purchases").isVisible()) || /^(Link · Next|Who is this\?)/.test(await page.getByTestId("main-action").innerText()))
      await page.getByRole("button", { name: /^(Income or a gift|Keep \$[\d.,]+ as income)/ }).click();
    else await page.getByTestId("main-action").click();
    await expect.poll(async () => ((await summary.isVisible()) ? "summary" : await slot.getAttribute("data-row-id", { timeout: 1_000 }).catch(() => "gone"))).not.toBe(rowId);
  }
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("review-saved")).toBeVisible();
}

test("J3 clear To review, one card at a time: ties and pending picks are cards in the queue", async ({ page, december }, testInfo) => {
  test.setTimeout(120_000);
  await open(page, "/review");
  const progress = page.getByTestId("review-progress");
  const count = Number(await progress.getAttribute("data-left"));
  expect(count).toBeGreaterThan(5);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "activity-review");

  // The tie is yours to pick, in its own card; its answer is a draft like any other.
  await open(page, `/review?row=${december.rows["chase-venmo-32"]}`);
  const tie = page.getByTestId("tie-card");
  await tie.getByRole("radio", { name: /Alex/ }).click();
  await tie.getByRole("button", { name: "Same money · Next" }).click();
  await draftsLanded(page);
  // So is the pending charge a posted row replaced (E4).
  await open(page, `/review?row=${december.rows["bar-tab-posted"]}`);
  const pick = page.getByTestId("pending-pick-card");
  await pick.getByRole("radio").first().click();
  await pick.getByRole("button", { name: "That one · Next" }).click();
  await draftsLanded(page);

  // Every other card, then Confirm all of it.
  await open(page, "/review");
  await draftAndConfirmAll(page);
  // What it saved, then Back to Home; To review is caught up.
  await expect(page.getByTestId("review-saved").getByRole("status")).toHaveText(`${count} saved`);
  await expect(page.getByTestId("keep-reviewing")).toHaveCount(0);
  const done = page.getByTestId("all-caught-up");
  // Saved: nothing waits, and the sidebar's count is gone.
  await open(page, "/review");
  await expect(done).toContainText("All caught up");
  await expect(done).toContainText("Nothing waits for you");
  await expect(page.getByTestId("nav-review-count")).toHaveCount(0);
  await page.getByRole("link", { name: "Back to Home" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("review-bar")).toHaveCount(0);
});

test("J6 R11 pick between two possible transfer matches: the button is never greyed out, and Tab's words", async ({ page, december }, testInfo) => {
  await open(page, "/activity");
  // In the full list, a short card points to the pick, which waits in To review.
  await page.getByRole("link", { name: /you to pick what it matches/ }).click();
  await page.waitForURL((url) => url.pathname === "/review");
  const tie = page.getByTestId("tie-card");
  await expect(tie).toContainText("VENMO PAYMENT");
  await expect(tie).toContainText("Which payment is this the same money as?");
  await expect(tie).not.toContainText(/\brows?\b|labels/);
  await expect(tie.getByRole("radio")).toHaveCount(2);
  await tie.getByRole("button", { name: "Same money · Next" }).click();
  await expect(tie.getByRole("alert")).toHaveText("Pick one, or tap Neither.");
  await screenshot(page, testInfo, "transfer-tie", { fullPage: false });

  await tie.getByRole("radio", { name: /Jordan/ }).click();
  await tie.getByRole("button", { name: "Same money · Next" }).click();
  expect(await confirmDrafts(page)).toEqual([expect.stringMatching(/^VENMO PAYMENT −\$32\.00 · \w+ \d+ → the same money as Jordan Lee, counted once$/)]);

  // The bank row stays in All, tagged with where the money counts; it's a Transfer too, paired, with the pick in its history.
  await open(page, "/activity");
  await expect(row(page, december.rows["chase-venmo-32"])).toContainText("counted in Venmo");
  await open(page, "/activity?type=Transfer");
  await openRow(page, december.rows["chase-venmo-32"], "VENMO PAYMENT");
  await expect(page.getByRole("radio", { name: "Transfer" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("link", { name: /Jordan/ })).toBeVisible();
  await open(page, `/activity/${december.rows["chase-venmo-32"]}`);
  await expect(page.getByRole("link", { name: /Jordan/ })).toBeVisible();
  await expect(page.getByTestId("tie-card")).toHaveCount(0);
});

test("J6 Neither: both rows count on their own, and the question doesn't come back", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["chase-venmo-32"]}`);
  const tie = page.getByTestId("tie-card");
  await tie.getByRole("button", { name: "Neither" }).click();
  expect(await confirmDrafts(page)).toEqual([expect.stringMatching(/^VENMO PAYMENT −\$32\.00 · \w+ \d+ → counts on its own$/)]);
  await open(page, `/review?row=${december.rows["chase-venmo-32"]}`);
  await expect(page.getByTestId("tie-card")).toHaveCount(0);
  // Only the pending pick still waits.
  await open(page, "/activity");
  await expect(page.getByTestId("asks-banner")).toContainText("1 payment needs you to pick what it matches");
});

test("E4 R11 two pending charges could have become this row: you pick, it shows the split it brings, and that one's split moves over", async ({ page, december }, testInfo) => {
  await open(page, `/review?row=${december.rows["bar-tab-posted"]}`);
  const pick = page.getByTestId("pending-pick-card");
  await expect(pick).toContainText("Death & Co charged $36.00. Which tab was it?");
  await expect(pick.getByRole("radio")).toHaveCount(2);
  await pick.getByRole("button", { name: "That one · Next" }).click();
  await expect(pick.getByRole("alert")).toHaveText("Pick one, or tap Neither.");

  await pick.getByRole("radio", { name: /34\.00/ }).click();
  await expect(pick.getByTestId("moved-shares")).toContainText("you $18.00, Sam $18.00");
  await pick.scrollIntoViewIfNeeded();
  await screenshot(page, testInfo, "pending-pick", { fullPage: false });
  await pick.getByRole("button", { name: "That one · Next" }).click();
  await confirmDrafts(page);

  // The $36 row now carries the $34 tab's even split with Sam, re-split to the cent, and its history says so.
  await open(page, `/activity/${december.rows["bar-tab-posted"]}`);
  await expect(page.getByRole("heading", { level: 1, name: "Death & Co" })).toBeVisible();
  await expect(page.getByTestId("pending-pick-card")).toHaveCount(0);
  const shares = page.locator("#shares");
  await expect(shares).toContainText("Sam");
  await expect(shares).toContainText("$18.00");
  await expect(history(page).first()).toContainText("Carried over");
  await open(page, `/review?row=${december.rows["bar-tab-posted"]}`);
  await expect(page.getByTestId("pending-pick-card")).toHaveCount(0);
});

// Pick and press the main button in one go, nothing in between (as fast as any keyboard): the card answers with that pick.
for (const [what, rowKey, testId, radio, button, drafted] of [
  ["a transfer match", "chase-venmo-32", "tie-card", /Jordan/, "Same money · Next", /You answered: the same money as Jordan Lee, counted once/],
  ["a pending charge", "bar-tab-posted", "pending-pick-card", /34\.00/, "That one · Next", /You answered: the split from the pending \$34\.00 charge/],
] as const) {
  test(`R11 the main button right after picking ${what}, in the same moment, answers with that pick: never a stale one`, async ({ page, december }) => {
    await open(page, `/review?row=${december.rows[rowKey]}`);
    const card = page.getByTestId(testId);
    await expect(card.getByRole("radio")).toHaveCount(2);
    await page.evaluate(
      ({ testId, radio, button }) => {
        const card = document.querySelector(`[data-testid=${testId}]`);
        const buttons = [...(card?.querySelectorAll("button") ?? [])];
        buttons.find((b) => b.getAttribute("role") === "radio" && new RegExp(radio).test(b.textContent ?? ""))?.click();
        buttons.find((b) => b.textContent?.trim() === button)?.click();
      },
      { testId, radio: radio.source, button },
    );
    await draftsLanded(page);
    await open(page, `/review?row=${december.rows[rowKey]}`);
    await expect(page.getByTestId("draft-note")).toContainText(drafted);
  });
}

test("E4 Neither: the posted row keeps its own labels, and the question doesn't come back", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["bar-tab-posted"]}`);
  await page.getByTestId("pending-pick-card").getByRole("button", { name: "Neither" }).click();
  await confirmDrafts(page);
  await open(page, `/review?row=${december.rows["bar-tab-posted"]}`);
  await expect(page.getByTestId("pending-pick-card")).toHaveCount(0);
});

test("R12 Activity says what it shows, filters are visible chips, search finds people with shares; a Home number's list counts no filter and shows no match card", async ({ page, december }) => {
  await open(page, "/activity");
  await expect(page.getByTestId("activity-summary")).toHaveText(/^All payments · \d+ payments · Nov \d+, 2026 – Jan \d+, 2027$/);
  // A paired half is listed, tagged with where its money counts.
  await expect(row(page, december.rows["chase-venmo-sushi"])).toContainText("counted in Venmo");
  // "alex" finds Ticketmaster: Alex has a share of it.
  await searchBox(page).fill("alex");
  await expect(row(page, december.rows["tickets"])).toBeVisible();
  await searchBox(page).fill("");
  await open(page, `/activity?category=${december.categories["restaurants"]}`);
  const chip = page.getByTestId("filter-chip");
  await expect(chip).toHaveText("Restaurants");
  await chip.click();
  await expect(page.getByTestId("filter-chip")).toHaveCount(0);
  // Opened from one of Home's numbers (its month): the list says what it is, the month is its frame (not a filter you
  // added, so Filters counts nothing), and the "pick what it matches" card, about other rows, stays on the whole list.
  await open(page, "/activity?from=2026-12-01&to=2026-12-31&counts=yourSpend");
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
  await expect(page.getByTestId("asks-banner")).toHaveCount(0);
  await open(page, "/activity");
  await expect(page.getByTestId("asks-banner")).toBeVisible();
});

test("G9 N14 paired transfers: in All tagged with where the money counts, and under the Transfer type; the hidden side names the payment that counts", async ({ page, december }) => {
  await open(page, "/activity");
  await expect(row(page, december.rows["chase-venmo-sushi"])).toContainText("counted in Venmo");
  // Two transfers (a card payment's two sides): neither counts, so it never says where.
  await expect(row(page, december.rows["card-payment-out"])).toContainText("same money");
  await expect(row(page, december.rows["card-payment-out"])).not.toContainText("counted");
  await open(page, "/activity?type=Transfer");
  await expect(row(page, december.rows["chase-venmo-sushi"])).toContainText("Transfer");
  await openRow(page, december.rows["chase-venmo-sushi"], "VENMO PAYMENT");
  await expect(page.getByRole("radio", { name: "Transfer" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Same money as Venmo −$32.00 · counted there.")).toBeVisible();
  // The counted side of money moved between your accounts is a transfer too, and says so.
  await open(page, `/activity/${december.rows["card-payment-in"]}`);
  await expect(page.getByRole("radio", { name: "Transfer" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Money moved between your accounts: both are transfers")).toBeVisible();
  await expect(page.getByText("counted only once")).toHaveCount(0);
  // A Venmo payment funded by the bank still counts, once.
  await open(page, `/activity/${december.rows["venmo-sam-sushi"]}`);
  await expect(page.getByText("so this one is counted only once")).toBeVisible();
});

test("G1 a row changed to Transfer shows under the Transfer type, out of the totals", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-to-jordan"]}`);
  await page.getByRole("radio", { name: "Transfer" }).click();
  await expect(page.getByText("Between my accounts. Not counted in any total.")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Activity" }).click();
  await page.getByRole("button", { name: /^Filters/ }).click();
  // W8: the Account picker names accounts the shared way: a card with its last four, Venmo as just "Venmo".
  const accounts = await page.getByRole("dialog", { name: "Filters" }).getByLabel("Account").locator("option").allInnerTexts();
  expect(accounts).toContain("Venmo");
  expect(accounts.filter((a) => /Venmo ··/.test(a))).toEqual([]);
  expect(accounts.some((a) => /··\d{4}$/.test(a))).toBe(true);
  await page.getByRole("dialog", { name: "Filters" }).getByRole("button", { name: "Transfer", exact: true }).click();
  await page.getByRole("dialog", { name: "Filters" }).getByRole("button", { name: /^Show [\d,]+ payments?$/ }).click();
  await expect(row(page, december.rows["venmo-to-jordan"])).toContainText("Transfer");
});

test("G13 a change shows who, when, before and after, and Undo restores it", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["whole-foods"]}`);
  await expect(page.getByText("The bank says: Groceries")).toBeVisible();
  await page.getByRole("button", { name: "Category: Groceries", exact: true }).click();
  await page.getByRole("option", { name: "Bars" }).click();
  await expect(page.getByRole("button", { name: "Category: Bars", exact: true })).toBeVisible();
  const latest = history(page).first();
  await expect(latest).toContainText("You");
  await expect(latest).toContainText("Category: Groceries → Bars");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "row-detail");
  await latest.getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByRole("button", { name: "Category: Groceries", exact: true })).toBeVisible();
  await expect(history(page).first()).toContainText("Undid: Category");
  // Saved: a reload shows the same.
  await open(page, `/activity/${december.rows["whole-foods"]}`);
  await expect(page.getByRole("button", { name: "Category: Groceries", exact: true })).toBeVisible();
});

test("G13 undo, then undo the undo: the first change no longer reads as undone", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["whole-foods"]}`);
  await page.getByRole("radio", { name: "Transfer" }).click();
  await expect(history(page).first()).toContainText("Type: Spending → Transfer");
  await history(page).first().getByRole("button", { name: /Undo/ }).click();
  await expect(history(page).nth(1)).toContainText("undone");
  await history(page).first().getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByRole("radio", { name: "Transfer" })).toHaveAttribute("aria-checked", "true");
  await expect(history(page).nth(2)).toContainText("Type: Spending → Transfer");
  await expect(history(page).nth(2)).not.toContainText("undone");
});

test("G5 archive a category: it stays on old rows and leaves the picker; + New makes one", async ({ page, december }) => {
  await open(page, "/accounts/categories");
  await page.getByTestId("category-row").filter({ hasText: "Bars" }).click();
  await page.getByRole("button", { name: "Merge or archive" }).click();
  await page.getByRole("button", { name: "Archive Bars" }).click();
  await expect(page.getByText(/Archived: kept on their payments/)).toBeVisible();

  await mainNav(page).getByRole("link", { name: "Activity" }).click();
  await openRow(page, december.rows["nye-bar"], "Bar Goto");
  await page.getByRole("button", { name: /Category: Bars/ }).click();
  await expect(page.getByRole("listbox", { name: "Categories" }).getByRole("option", { name: "Bars" })).toHaveCount(0);
  // Typing an archived name offers it back, not a duplicate.
  const find = page.getByRole("combobox", { name: "Find or create a category" });
  await find.fill("bars");
  await expect(page.getByRole("option", { name: "Bring back “Bars”" })).toBeVisible();
  await expect(page.getByRole("option", { name: /^Create/ })).toHaveCount(0);
  await find.fill("Treats");
  await page.getByRole("option", { name: "Create “Treats”" }).click();
  await expect(page.getByRole("button", { name: "Category: Treats", exact: true })).toBeVisible();
});

test("W1 W2 the category search: likely ones first, Enter picks the highlighted match, Create only when nothing matches", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["nye-bar"]}`);
  await page.getByRole("button", { name: /^Category: / }).click();
  const list = page.getByRole("listbox", { name: "Categories" });
  const find = page.getByRole("combobox", { name: "Find or create a category" });
  // W2: the bank's guess on top, under Suggested.
  await expect(list).toContainText(/^Suggested/);
  await expect(list.getByRole("option").first()).toHaveText("Bars");
  // W1: "gift" with Gifts listed: Enter picks Gifts, and creates nothing.
  await find.fill("gift");
  await expect(list.getByRole("option", { name: "Gifts" })).toHaveAttribute("data-active", "true");
  await expect(list.getByRole("option", { name: "Create “gift”" })).toBeVisible();
  await find.press("Enter");
  await expect(page.getByRole("button", { name: "Category: Gifts", exact: true })).toBeVisible();
  await open(page, "/accounts/categories");
  await expect(page.getByTestId("category-row").filter({ hasText: /^gift$/ })).toHaveCount(0);
  // ↓ moves the highlight; Enter picks it.
  await open(page, `/activity/${december.rows["nye-bar"]}`);
  await page.getByRole("button", { name: /^Category: / }).click();
  await expect(list.getByRole("option").nth(0)).toHaveAttribute("data-active", "true");
  await find.press("ArrowDown");
  const second = list.getByRole("option").nth(1);
  await expect(second).toHaveAttribute("data-active", "true");
  const name = (await second.innerText()).trim();
  await find.press("Enter");
  await expect(page.getByRole("button", { name: `Category: ${name}`, exact: true })).toBeVisible();
  // A list closed without picking opens on its first line again, never where its highlight was left.
  await page.getByRole("button", { name: /^Category: / }).click();
  await find.press("ArrowDown");
  await find.press("Escape");
  await page.getByRole("button", { name: /^Category: / }).click();
  await expect(list.getByRole("option").first()).toHaveAttribute("data-active", "true");
  await find.press("Escape");
  // Nothing matches: Enter creates it.
  await page.getByRole("button", { name: /^Category: / }).click();
  await find.fill("Pet stuff");
  await find.press("Enter");
  await expect(page.getByRole("button", { name: "Category: Pet stuff", exact: true })).toBeVisible();
});

test("G3 G4 rename, then merge, and every row follows", async ({ page, december }, testInfo) => {
  await open(page, "/accounts/categories");
  await page.getByTestId("category-row").filter({ hasText: "Restaurants" }).click();
  await page.getByLabel("Name").fill("Eating out");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("category-row").filter({ hasText: "Eating out" })).toBeVisible();

  await page.getByTestId("category-row").filter({ hasText: "Entertainment" }).click();
  await page.getByRole("button", { name: "Merge or archive" }).click();
  await page.getByLabel("Merge into").selectOption({ label: "Concerts" });
  await expect(page.getByText(/Its 1 payment moves there/)).toBeVisible();
  await page.getByRole("button", { name: "Merge 1 payment into Concerts" }).click();
  await expect(page.getByTestId("category-row").filter({ hasText: "Entertainment" })).toHaveCount(0);
  await expect(history(page).first()).toContainText("Merged: Entertainment → Concerts");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "categories-merged");

  await mainNav(page).getByRole("link", { name: "Activity" }).click();
  await expect(row(page, december.rows["dinner-tacos"])).toContainText("Eating out");
  await openRow(page, december.rows["tickets"], "Ticketmaster");
  await expect(page.getByRole("button", { name: "Category: Concerts", exact: true })).toBeVisible();
  await expect(history(page).first()).toContainText("Merged: Entertainment → Concerts");
});

test("G6 map the bank's Entertainment to your Concerts", async ({ page }) => {
  await open(page, "/accounts/categories");
  const select = page.getByLabel("Bank's Entertainment becomes");
  await select.selectOption({ label: "Concerts" });
  await expect(history(page).first()).toContainText("Bank's Entertainment: Entertainment → Concerts");
  await open(page, "/accounts/categories");
  await expect(page.getByLabel("Bank's Entertainment becomes").locator("option:checked")).toHaveText("Concerts");
});

test("G10 G11 rows before Tab are grey with a note, and still editable", async ({ page, december }) => {
  await open(page, "/activity");
  await expect(page.getByTestId("before-tab-note")).toContainText("as the bank labeled them");
  await openRow(page, december.rows["nov-dinner"], "Via Carota");
  await expect(page.getByTestId("before-tab-note")).toBeVisible();
  await expect(page.getByText("In To review")).toHaveCount(0);
  await page.getByRole("radio", { name: "Transfer" }).click();
  // Edited: it counts as reviewed, no longer "as the bank labeled it".
  await expect(page.getByTestId("before-tab-note")).toHaveCount(0);
});

test("G14 To review opens with a one-time note on your start week; closed, it stays closed", async ({ page }, testInfo) => {
  await open(page, "/review");
  const note = page.getByTestId("review-intro");
  await expect(note).toContainText("Everything from Dec 1 on is here.");
  await expect(note).toContainText("Older history stays as your bank labeled it.");
  await screenshot(page, testInfo, "review-intro", { fullPage: false });
  await note.getByRole("button", { name: "Got it, hide this note" }).click();
  await expect(note).toHaveCount(0);
  await open(page, "/review");
  await expect(page.getByTestId("card-slot")).toHaveCount(1);
  await expect(note).toHaveCount(0);
});

test("G10 a tie on rows from before Tab isn't asked in To review, and is picked on its own row", async ({ page }) => {
  const cards = async () => {
    await open(page, "/review");
    return Number(await page.getByTestId("review-progress").getAttribute("data-left"));
  };
  const before = await cards();
  // November: one $29 Venmo to Jordan, and two Chase VENMO PAYMENT rows that could each be it.
  await addRows(page, [
    { account: "Venmo", amount: -2900, name: "Jordan Lee", date: "2026-11-20" },
    { account: "Chase Checking", amount: -2900, name: "VENMO PAYMENT", date: "2026-11-20" },
    { account: "Chase Checking", amount: -2900, name: "VENMO PAYMENT", date: "2026-11-21" },
  ]);
  // Not in To review: the queue holds no more cards than before.
  expect(await cards()).toBe(before);
  await open(page, "/activity?q=Jordan%20Lee");
  await page.getByTestId("activity-row").filter({ hasText: "$29.00" }).first().click();
  const card = page.getByTestId("tie-card");
  await expect(card).toBeVisible();
  await expect(card.getByRole("radio")).toHaveCount(2);
  await card.getByRole("radio").first().click();
  await card.getByRole("button", { name: "Same money" }).click();
  await expect(card).toHaveCount(0);
});

test("G10 the before-Tab note names your start date", async ({ page }) => {
  await open(page, "/activity");
  await expect(page.getByTestId("before-tab-note")).toContainText("Before Dec 1, a week before you connected");
});

test("filters and search narrow the list, and Back keeps them", async ({ page, december }) => {
  await open(page, "/activity");
  await searchBox(page).fill("whole foods");
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole("button", { name: /Filters/ }).click();
  const filters = page.getByRole("dialog", { name: "Filters" });
  await filters.getByLabel("From").fill("2026-12-01");
  await filters.getByLabel("To").fill("2026-12-31");
  await filters.getByRole("button", { name: "Show 1 payment" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(page).toHaveURL(/from=2026-12-01/);
  await expect(page).toHaveURL(/q=whole\+foods/);
  await openRow(page, december.rows["whole-foods"], "Whole Foods");
  await page.getByRole("main").getByRole("link", { name: "Activity" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(searchBox(page)).toHaveValue("whole foods");

  await open(page, `/activity?person=${december.people["alex"]}`);
  await expect(row(page, december.rows["tickets"])).toHaveCount(1);
  await expect(row(page, december.rows["whole-foods"])).toHaveCount(0);
  await open(page, "/activity?view=left");
  await expect(row(page, december.rows["venmo-alex-160"])).toContainText("$160.00 left");
});

test("a view picked right after typing keeps the search", async ({ page }) => {
  await open(page, "/activity");
  await searchBox(page).fill("venmo");
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await expect(page).toHaveURL(/view=split/);
  await expect(page).toHaveURL(/q=venmo/);
  await expect(searchBox(page)).toHaveValue("venmo");
});

test("Clear filters clears the search box, the list and the address together", async ({ page }) => {
  await open(page, "/activity?account=nope");
  await searchBox(page).fill("venmo");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(searchBox(page)).toHaveValue("");
  await expect(rows(page).first()).toBeVisible();
});

test("the Activity tab starts fresh: the search box follows the address when it changes from outside", async ({ page }) => {
  await open(page, "/activity");
  const all = await rows(page).count();
  await searchBox(page).fill("venmo");
  await expect(page).toHaveURL(/q=venmo/);
  // The address changes at once; the list redraws a moment later (Next updates it in a transition).
  // Wait for the narrower list rather than counting the old one.
  await expect.poll(() => rows(page).count()).toBeLessThan(all);
  await mainNav(page).getByRole("link", { name: "Activity" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(searchBox(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(all);
});

test("the Activity tab tapped while still typing drops the search for good", async ({ page }) => {
  await open(page, "/activity");
  const all = await rows(page).count();
  await searchBox(page).fill("venmo");
  await mainNav(page).getByRole("link", { name: "Activity" }).click();
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/activity$/);
  await expect(searchBox(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(all);
});

test("typing in the search box keeps every letter and the caret where it is", async ({ page }) => {
  await open(page, "/activity");
  const search = searchBox(page);
  await search.pressSequentially("venmo transfer", { delay: 20 });
  await expect(search).toHaveValue("venmo transfer");
  await expect(page).toHaveURL(/q=venmo\+transfer/);
  await search.fill("venmo");
  await search.press("Home");
  for (let i = 0; i < 3; i++) await search.press("ArrowRight");
  await page.keyboard.type("XY", { delay: 100 });
  await expect(search).toHaveValue("venXYmo");
  await expect(page).toHaveURL(/q=venXYmo/);
});

test("Bring back on a category under an archived parent says what to do", async ({ page }) => {
  await open(page, "/accounts/categories");
  await page.getByRole("button", { name: "New" }).click();
  await page.getByLabel("Name").fill("Food & drink");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByTestId("category-row").filter({ hasText: "Bars" }).click();
  await page.getByLabel("Sits under").selectOption({ label: "Food & drink" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // A parent archives with the ones under it (P23).
  await page.getByTestId("category-row").filter({ hasText: "Food & drink" }).click();
  await page.getByText("Merge or archive").click();
  await page.getByRole("button", { name: /^Archive Food & drink/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const archived = page.getByRole("region", { name: /Archived/ });
  await archived.getByRole("listitem").filter({ hasText: "Bars" }).getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Bars sits under Food & drink: bring back Food & drink instead");
  await expect(archived.getByRole("listitem").filter({ hasText: "Bars" })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 Activity, a row and Categories fit the screen in ${colorScheme} mode`, async ({ page, december }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    for (const [path, name] of [
      ["/activity", "activity"],
      [`/activity/${december.rows["tickets"]}`, "row-split"],
      ["/accounts/categories", "categories-mapping"],
    ] as const) {
      await open(page, path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectFitsWidth(page);
      if (colorScheme === "dark") await screenshot(page, testInfo, `${name}-dark`);
      else if (name !== "activity") await screenshot(page, testInfo, name);
    }
  });
}

test("on a slow phone, a view tapped mid-typing keeps every letter typed", async ({ page }) => {
  await open(page, "/activity");
  // A slow CPU keeps React a beat behind the address, where an older copy of the filters could win.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 20 });
  await searchBox(page).pressSequentially("venmo", { delay: 0 });
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await expect(searchBox(page)).toHaveValue("venmo");
  await expect(page).toHaveURL(/view=split/);
  await expect(page).toHaveURL(/q=venmo(&|$)/);
});

test.describe("signed out mid-session", () => {
  // The refused action logs a server error in the browser; that's expected here.
  test.use({ expectedConsoleError: /Server Components render|Sign in first|digest|500/ });

  test("a change says to sign in again, not to try again", async ({ page, december }) => {
    await open(page, `/review?row=${december.rows["venmo-fee"]}`);
    await page.context().clearCookies();
    await page.getByTestId("main-action").click();
    // The draft couldn't be saved: the card says why, and it's To do again.
    await expect(page.getByTestId("review-notice")).toContainText("Sign in again to save that");
  });
});
