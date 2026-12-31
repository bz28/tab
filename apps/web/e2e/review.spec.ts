import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, expectOneMoneyFormat, isPhone, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * To review, one card at a time (M4–M8): Home's bar, a split with a
 * pre-ticked face, custom amounts, Undo, a payback linked, All caught up;
 * and the keys on a laptop. (Sync now: sync-now.spec.ts.)
 */
test.describe.configure({ timeout: 120_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** A fresh December with Los Tacos split with Alex twice before, and a new Los Tacos first in the queue. */
async function withSplitHistory(page: Page, email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--split-history");
  await open(page, "/");
  return JSON.parse(stdout) as DecemberIds;
}

const card = (page: Page) => page.getByTestId("review-card");
const main = (page: Page) => page.getByTestId("main-action");
const progress = (page: Page) => page.getByTestId("review-progress");
const undoBar = (page: Page) => page.getByTestId("undo-bar");

/** Answers whatever card is up with its main button (a tie or a pending pick: Neither; money in for nothing owed: Income or a gift), until All caught up. */
async function finishQueue(page: Page) {
  const done = page.getByTestId("all-caught-up");
  const slot = page.getByTestId("card-slot");
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    const rowId = await slot.getAttribute("data-row-id");
    const tie = page.getByTestId("tie-card").or(page.getByTestId("pending-pick-card"));
    if (await tie.isVisible()) await tie.getByRole("button", { name: "Neither" }).click();
    // Money in from someone who owes nothing asks what it paid back for: answer Income or a gift.
    else if (await page.getByTestId("purchases").isVisible()) await page.getByRole("button", { name: /^Income or a gift/ }).click();
    else await main(page).click();
    // The next card (or the end) once this one is saved.
    // The card, or the end once there is no card (a quick read: the card may go while it looks).
    await expect.poll(async () => ((await done.isVisible()) ? "done" : await slot.getAttribute("data-row-id", { timeout: 1_000 }).catch(() => "gone")), { timeout: 15_000 }).not.toBe(rowId);
  }
  await expect(done).toBeVisible();
}

test("M4 M5 Start, split with a pre-tick, custom amounts, Undo, a payback linked, All caught up", async ({ page, workerEmail }, testInfo) => {
  const ids = await withSplitHistory(page, workerEmail);

  // Home's bar: how many, about how long, and how many look like splits (Los Tacos, by M1's rule).
  const bar = page.getByTestId("review-bar");
  const count = Number(await bar.getByTestId("to-review").innerText());
  expect(count).toBeGreaterThan(5);
  await expect(page.getByTestId("review-bar-details")).toHaveText(/^About \d+ minutes? · 1 looks like a split$/);
  await screenshot(page, testInfo, "review-home");
  await bar.getByRole("link", { name: "Start" }).click();
  await page.waitForURL("**/review");

  // The first card: Los Tacos, Alex pre-ticked because you split Los Tacos with him twice, and the card says so.
  await expect(progress(page)).toContainText(`1 of ${count}`);
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(card(page)).toContainText("Who was this for?");
  const alex = page.getByRole("checkbox", { name: /^Alex Chen/ });
  await expect(alex).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("split-why")).toHaveText("Alex is ticked: you split Los Tacos No. 1 with them 2 times. Tap to change.");
  await expect(main(page)).toHaveText(/Split 2 ways · Next/);
  await expectFitsWidth(page);
  await expectOneMoneyFormat(page);
  await screenshot(page, testInfo, "review-card-suggested");

  // Tap Sam: an even 3-way split at once; nothing is saved yet.
  await page.getByRole("checkbox", { name: /^Sam Park/ }).click();
  await expect(main(page)).toHaveText(/Split 3 ways · Next/);
  await expect(page.getByTestId("face-amount")).toHaveCount(3);
  for (const amount of await page.getByTestId("face-amount").all()) await expect(amount).toContainText("$30.00");

  // Tap an amount: custom amounts, which must add up to the row before Save goes through.
  await page.getByTestId("face-amount").first().click();
  await page.getByLabel("Your share").fill("40");
  await expect(page.getByTestId("adds-up")).toContainText("$10.00 over");
  await main(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The shares" })).toHaveText("The shares have to add up to $90.00.");
  await page.getByLabel("Alex Chen's share").fill("25");
  await page.getByLabel("Sam Park's share").fill("25");
  await expect(page.getByTestId("adds-up")).toContainText("$90.00 ✓");
  await screenshot(page, testInfo, "review-custom-amounts");
  await main(page).click();

  // Saved: the next card, and a bar naming the change with Undo.
  await expect(undoBar(page)).toContainText("Los Tacos No. 1 split 3 ways · Alex and Sam owe $25.00 each");
  await expect(progress(page)).toContainText(`2 of ${count}`);
  await screenshot(page, testInfo, "review-next-undo", { fullPage: false });
  await undoBar(page).getByRole("button", { name: "Undo" }).click();
  // Undone through history: Los Tacos is back, as it was (Alex still the suggestion).
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(progress(page)).toContainText(`1 of ${count}`);
  await expect(page.getByRole("checkbox", { name: /^Alex Chen/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("checkbox", { name: /^Sam Park/ }).click();
  await main(page).click();
  await expect(undoBar(page)).toContainText("Alex and Sam owe $30.00 each");

  // Skip the Venmo to Jordan: it comes round again at the end.
  await expect(card(page)).toContainText("Jordan Lee");
  await page.getByRole("button", { name: /^Skip/ }).click();

  // Money in from Alex Chen: matched by exact name; his open shares ticked oldest first, as far as $150.00 goes.
  await expect(card(page)).toContainText("Alex Chen paid you");
  await expect(card(page)).toContainText("Is this Alex paying you back?");
  const shares = page.getByRole("list", { name: "Alex Chen's open shares" }).getByRole("checkbox");
  // Los Tacos Nov 25 $45.00, his starting balance $40.00, Los Tacos Dec 2 $30.00, then $35.00 of Dec 10's $40.00.
  await expect(shares).toHaveText([/Nov 25 · oldest\s*\$45\.00/, /Nov 30\s*\$40\.00/, /Dec 2\s*\$30\.00/, /Dec 10 · \$5\.00 stays open\s*\$35\.00/]);
  for (const share of await shares.all()) await expect(share).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("left-over")).toContainText("$0.00");
  await expect(main(page)).toHaveText(/Yes, link \$150\.00 · Next/);
  await screenshot(page, testInfo, "review-money-in");
  // Untick the last: it fills the others, and $35.00 is left over.
  await shares.last().click();
  await expect(page.getByTestId("left-over")).toContainText("$35.00");
  await expect(main(page)).toHaveText(/Yes, link \$115\.00 · Next/);
  await main(page).click();
  await expect(undoBar(page)).toContainText("Linked $115.00 from Alex · 3 shares paid back · $35.00 left");

  // Close keeps your place; Start resumes at the first card left.
  await expect(card(page)).toContainText("Sam Park");
  await page.getByRole("button", { name: /^Close/ }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.getByTestId("review-bar").getByRole("link", { name: "Start" }).click();
  await expect(card(page)).toContainText("Sam Park");
  await expect(progress(page)).toContainText(`3 of ${count}`);

  // A Zelle "from Alex Chen" is Alex's: the name reader finds him in the bank's words (N1).
  await page.getByRole("button", { name: /^Skip/ }).click();
  await expect(card(page)).toContainText("Zelle from Alex Chen");
  await expect(card(page)).toContainText("Is this Alex paying you back?");

  await finishQueue(page);
  await expect(page.getByTestId("all-caught-up")).toContainText(/^All caught up.*reviewed in \d+ minutes?\. 1 split saved, \d+ paybacks? linked\./s);
  await screenshot(page, testInfo, "review-caught-up");
  // Saved: Home has no bar now, and the split is on the row.
  await page.getByRole("link", { name: "Back to Home" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("review-bar")).toHaveCount(0);
  await open(page, `/activity/${ids.rows["tacos-new"]}`);
  await expect(page.getByText("Sam Park").first()).toBeVisible();
});

test("M6 on a laptop: 1–9 pick people, ↵ saves, M just me, → skips, ⌘Z undoes, Esc closes; R on Home starts", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "keys are for the laptop");
  await withSplitHistory(page, workerEmail);
  await page.keyboard.press("r");
  await page.waitForURL("**/review");
  // The queue sits on the left; the card in the middle.
  const queue = page.getByRole("complementary", { name: "Queue" });
  await expect(queue.getByRole("button", { name: /Los Tacos/ })).toHaveAttribute("aria-current", "step");

  // 2 is the second face (Sam: Alex is first, pre-ticked); ↵ saves 3 ways.
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await page.keyboard.press("2");
  await expect(main(page)).toHaveText(/Split 3 ways · Next/);
  await page.keyboard.press("Enter");
  await expect(undoBar(page)).toContainText("Los Tacos No. 1 split 3 ways");
  await expect(queue.getByRole("link", { name: /Los Tacos/ })).toBeVisible();

  // ⌘Z (Ctrl+Z) undoes it: Los Tacos is back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(undoBar(page)).toContainText("Undone.");

  // M: just me. → skips the next.
  await page.keyboard.press("m");
  await expect(undoBar(page)).toContainText("Los Tacos No. 1: just you");
  await expect(card(page)).toContainText("Jordan Lee");
  // In a text field, keys are the field's: ⌘Z undoes the typing, not the last card (Los Tacos); ↵ on Back to card goes back.
  await page.getByTestId("face-amount").first().click();
  const yours = page.getByLabel("Your share");
  await yours.fill("31");
  await yours.press("ControlOrMeta+z");
  await expect(undoBar(page)).not.toContainText("Undone.");
  await expect(yours).toBeVisible();
  await page.getByRole("button", { name: "Back to card" }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toContainText("Jordan Lee");
  await expect(card(page)).toContainText("Who was this for?");
  await page.keyboard.press("ArrowRight");
  await expect(card(page)).toContainText("Alex Chen paid you");

  // Click any card in the queue to jump to it.
  await queue.getByRole("button", { name: /Zelle from Alex Chen/ }).click();
  await expect(card(page)).toContainText("Zelle from Alex Chen");
  // N: Income or a gift, not a payback.
  await page.keyboard.press("n");
  await expect(undoBar(page)).toContainText("Zelle from Alex Chen: income or a gift, not a payback");

  await page.keyboard.press("Escape");
  await page.waitForURL((url) => url.pathname === "/");
});

test("M7 the next card shows only once the last save is read back; presses meanwhile do nothing", async ({ page, workerEmail }) => {
  const ids = await withSplitHistory(page, workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-alex-150"]}`);
  await expect(main(page)).toHaveText(/Yes, link \$125\.00 · Next/);
  // Slow every server action, so the save is still out when the next press lands.
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await main(page).click();
  await expect(main(page)).toHaveText(/Saving…/);
  await expect(card(page)).toContainText("Alex Chen paid you");
  await expect(card(page)).toContainText("+$150.00");
  await main(page).click();
  await page.keyboard.press("Enter");
  await expect(undoBar(page)).toContainText("Linked $125.00 from Alex · 3 shares paid back", { timeout: 15_000 });
  await page.unrouteAll({ behavior: "wait" });
  // The next card of Alex's reads the saved ledger: nothing of his is left to pay, so nothing is offered twice.
  await open(page, `/review?row=${ids.rows["venmo-alex-160"]}`);
  await expect(card(page)).toContainText("What did Alex pay you back for?");
  await expect(main(page)).toHaveText(/Save · Next/);
});

test("M3 saving a card's category counts it done and keeps it on screen; Skip then moves on without losing it", async ({ page, workerEmail }) => {
  await withSplitHistory(page, workerEmail);
  await open(page, "/review");
  await expect(card(page)).toContainText("Los Tacos No. 1");
  const count = Number((await progress(page).innerText()).replace(/^.*of /s, ""));
  await page.getByRole("button", { name: "Category: No category" }).click();
  await page.getByRole("option", { name: /Bars/ }).click();
  await expect(undoBar(page)).toContainText("Los Tacos No. 1: Bars");
  // Still the card, to say who it was for, with the same suggestion (Alex, and why); counted done.
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(page.getByRole("checkbox", { name: /^Alex Chen/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("split-why")).toContainText("Alex is ticked: you split Los Tacos No. 1 with them 2 times.");
  await expect(progress(page)).toContainText(`1 of ${count}`);
  // Split it, then undo the split: the category still checks the row, so the card stays counted done.
  await main(page).click();
  await expect(undoBar(page)).toContainText("Los Tacos No. 1 split 2 ways");
  await undoBar(page).getByRole("button", { name: "Undo" }).click();
  await expect(undoBar(page)).toContainText("Undone.");
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(progress(page)).toContainText(`1 of ${count}`);
  await page.getByRole("button", { name: /^Skip/ }).click();
  await expect(card(page)).toContainText("Jordan Lee");
  await expect(progress(page)).toContainText(`2 of ${count}`);
  // Close and come back: it's done, not lost and not asked again; the run still counts it.
  await open(page, "/review");
  await expect(card(page)).toContainText("Jordan Lee");
  await expect(progress(page)).toContainText(`2 of ${count}`);
});

test("M3 a card undone elsewhere leaves the run for good: once its row is reviewed another way, its old words don't come back", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "the laptop's queue lists what's done");
  const ids = await withSplitHistory(page, workerEmail);
  await open(page, "/review");
  await main(page).click();
  await expect(undoBar(page)).toContainText("Los Tacos No. 1 split 2 ways");
  // Undo it from the row's own history, then label it there (which reviews it again).
  await open(page, `/activity/${ids.rows["tacos-new"]}`);
  await page.getByTestId("history-entry").first().getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByRole("link", { name: "Review it" })).toBeVisible();
  await open(page, "/review");
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await open(page, `/activity/${ids.rows["tacos-new"]}`);
  await page.getByRole("button", { name: "Category: No category" }).click();
  await page.getByRole("option", { name: /Bars/ }).click();
  await expect(page.getByRole("link", { name: "Review it" })).toHaveCount(0);
  // Back in the queue: Los Tacos is neither a card nor a ✓ with its old "split" words.
  await open(page, "/review");
  const queue = page.getByRole("complementary", { name: "Queue" });
  await expect(queue.getByRole("link", { name: /Los Tacos/ })).toHaveCount(0);
  await expect(card(page)).not.toContainText("Los Tacos No. 1");
});

test.describe("read-back failing", () => {
  test.use({ expectedConsoleError: /Failed to fetch|net::ERR_FAILED|Server Components|digest/ });

  test("M7 a save that can't be read back holds the queue: no card from a stale screen, and Reload", async ({ page, workerEmail }) => {
  const ids = await withSplitHistory(page, workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-alex-150"]}`);
  // The save goes through; every read after it fails.
  let saves = 0;
  await page.route("**/*", async (route) => {
    const headers = route.request().headers();
    if (route.request().method() === "POST" && headers["next-action"] && saves++ > 0) return route.abort();
    // The app's own refresh (a Plaid ping or another tab would trigger one) fails too, so the screen stays behind until Reload.
    if (headers["rsc"] && saves > 0) return route.abort();
    await route.continue();
  });
  await main(page).click();
  await expect(page.getByTestId("review-stale")).toContainText("the next card waits for a reload.");
  await expect(card(page)).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  // One notice says so, with Reload (the app's): the queue itself only says why no card shows.
  await expect(page.getByRole("button", { name: "Reload" })).toHaveCount(1);
  // The save just made can still be undone from the held screen.
  await expect(undoBar(page).getByRole("button", { name: "Undo" })).toBeVisible();
  await page.getByTestId("stale-notice").getByRole("button", { name: "Reload" }).click();
  await expect(card(page)).toBeVisible();
  await expect(card(page)).not.toContainText("+$150.00");
  // The run still counts the card saved while the screen was behind.
  await expect(progress(page)).toContainText(/^(To review: )?2 of /);
});
});
