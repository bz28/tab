import type { Page } from "@playwright/test";

import { addRows } from "./seed-accounts";
import { draftsLanded, expect, expectFitsWidth, expectOneMoneyFormat, isPhone, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * To review as drafts (M3–M6, R1–R10): answering a card drafts it and counts
 * nothing; Next, Back, Skip and jumping move freely; Ready to save lists every
 * answer with what it changes; Save, in the header or the summary, writes every
 * ready answer in one tap and shows what it saved, with Undo (U7). To hold one
 * back, Discard it from its card. Drafts
 * live on the server, so another device carries on where you were.
 */
test.describe.configure({ timeout: 150_000 });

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
const slot = (page: Page) => page.getByTestId("card-slot");
const main = (page: Page) => page.getByTestId("main-action");
const progress = (page: Page) => page.getByTestId("review-progress");
const summary = (page: Page) => page.getByTestId("review-summary");
const lines = (page: Page) => page.getByTestId("summary-line");
/** Cards left in the queue: the one counter's own number (it says "N to do · …" on a phone; a laptop has the column). */
const total = async (page: Page) => Number(await progress(page).getAttribute("data-left"));

/** Answers every card still waiting with its plainest answer (a tie or pending pick: Neither; money in for nothing owed: Income or a gift), until the summary. */
async function draftTheRest(page: Page) {
  for (let i = 0; i < 40 && !(await summary(page).isVisible()); i++) {
    const rowId = await slot(page).getAttribute("data-row-id");
    const ask = page.getByTestId("tie-card").or(page.getByTestId("pending-pick-card"));
    if (await ask.isVisible()) await ask.getByRole("button", { name: "Neither" }).click();
    // Money in Tab doesn't tick for you (a list to pick from, or open shares with nothing ticked): Income or a gift,
    // or, on money partly linked already, Keep what's left as income (AA1: money left stays until linked or kept).
    else if ((await page.getByTestId("purchases").isVisible()) || /^(Link · Next|Who is this\?)/.test(await main(page).innerText()))
      await page.getByRole("button", { name: /^(Income or a gift|Keep \$[\d.,]+ as income)/ }).click();
    else await main(page).click();
    await expect.poll(async () => ((await summary(page).isVisible()) ? "summary" : await slot(page).getAttribute("data-row-id", { timeout: 1_000 }).catch(() => "gone"))).not.toBe(rowId);
  }
  await expect(summary(page)).toBeVisible();
}

/** Opens the queue: the column on a laptop, the counter's sheet on a phone. */
async function queue(page: Page, phone: boolean) {
  if (phone) {
    await progress(page).click();
    return page.getByRole("dialog", { name: "To review" });
  }
  return page.getByRole("complementary", { name: "Queue" });
}

test("M5 R1 R3 R4 R10 W3 W4 W6 draft cards, jump around, set a category, confirm part, carry on from another device, confirm the rest", async ({ page, browser, workerEmail, workerAccount }, testInfo) => {
  const phone = isPhone(testInfo);
  const ids = await withSplitHistory(page, workerEmail);
  const spendBefore = await page.getByTestId("your-spend").innerText().catch(() => "");

  // Home's bar: the queue's count, and Start.
  const bar = page.getByTestId("review-bar");
  const count = Number(await bar.getByTestId("to-review").innerText());
  expect(count).toBeGreaterThan(5);
  await expect(page.getByTestId("review-bar-details")).toHaveText(/^About \d+ minutes? · 1 looks like a split$/);
  await bar.getByRole("link", { name: "Start" }).click();
  await page.waitForURL("**/review");

  // Los Tacos, Alex pre-ticked (split with him twice). Tap Sam: an even 3-way split; Next drafts it and saves nothing.
  await expect(progress(page)).toHaveAttribute("data-left", String(count));
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(page.getByRole("checkbox", { name: /^Alex Chen/ })).toHaveAttribute("aria-checked", "true");
  // W6: every face's name shows whole, the laptop's key beside it or under it (never "Jordan …").
  for (const face of await page.locator('[data-face][aria-checked="false"]').all()) {
    const name = face.locator("xpath=following-sibling::span[1]");
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  }
  // W4: why, weighed against every Los Tacos you answered.
  await expect(page.getByTestId("split-why")).toHaveText(/^Alex is ticked: you split Los Tacos No\. 1 with them (\d+) of \1 times\. Tap to change\.$/);
  await page.getByRole("checkbox", { name: /^Sam Park/ }).click();
  await expect(main(page)).toHaveText(/Split 3 ways · Next/);
  await expectFitsWidth(page);
  await expectOneMoneyFormat(page);
  await screenshot(page, testInfo, "review-card", { fullPage: false });
  await main(page).click();

  // The next card at once, and the header says one is drafted.
  await expect(card(page)).toContainText("Jordan Lee");
  await expect(progress(page)).toHaveAttribute("data-left", String(count));
  await expect(page.getByTestId("save-all")).toHaveText("Save 1");
  // W3: money out with no category says so, right in its row.
  await expect(page.getByTestId("card-category")).toHaveAccessibleName("Category: No category, pick one");
  // The category is a fixed row on every card; picking one is part of the draft, nothing more.
  await page.getByTestId("card-category").click();
  // Gifts is suggested for Jordan (the last category on his payments) and listed A–Z too: the first is the suggestion.
  await page.getByRole("option", { name: "Gifts" }).first().click();
  await expect(page.getByTestId("card-category")).toContainText("Gifts");
  await expect(card(page)).toContainText("Jordan Lee");
  await main(page).click();

  // Money in from Alex: his drafted Los Tacos share ($30.00) is there to tick, from the draft above.
  await expect(card(page)).toContainText("Alex Chen paid you");
  await expect(page.getByRole("list", { name: "Alex Chen's open shares" })).toContainText("Dec 2");
  await screenshot(page, testInfo, "review-money-in", { fullPage: false });
  // Nothing is ticked for you: tick the tacos share, then link it.
  await expect(main(page)).toHaveText(/^Link · Next/);
  await page.getByRole("list", { name: "Alex Chen's open shares" }).getByRole("checkbox", { name: /Los Tacos No\. 1.*Drafted in To review/ }).click();
  await expect(main(page)).toHaveText(/^Yes, link \$30\.00 · Next/);
  await main(page).click();

  // Back: the card before, as you drafted it, saying so.
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(card(page)).toContainText("Alex Chen paid you");
  await expect(page.getByTestId("draft-note")).toContainText("Not saved yet.");
  await expect(page.getByTestId("draft-note")).toContainText("Your answers change the numbers when you save.");

  // Jump: the queue lists every card left, drafted ones with what they'll do.
  const list = await queue(page, phone);
  await expect(list.getByTestId("queue-card").filter({ hasText: "Los Tacos No. 1" }).first()).toHaveAttribute("data-state", "drafted");
  await screenshot(page, testInfo, "review-queue", { fullPage: false });
  await list.getByRole("button", { name: /Zelle from Alex Chen/ }).click();
  await expect(card(page)).toContainText("Alex Chen paid you · Zelle");

  // Nothing counted yet: Home's numbers are what's confirmed.
  await expect(page.locator('[data-testid="review-screen"][aria-busy="true"]')).toHaveCount(0);
  await open(page, "/");
  if (spendBefore) await expect(page.getByTestId("your-spend")).toHaveText(spendBefore);
  // Home leads with what isn't saved: 3 answers, and the cards still to do (together, every card left).
  await expect(page.getByTestId("not-saved")).toHaveText("3");
  await expect(page.getByTestId("review-bar")).toContainText(`3 not saved yet · ${count - 3} to do`);

  // The summary: every draft and what it does, and what saving changes.
  await open(page, "/review?summary=1");
  await expect(summary(page)).toBeVisible();
  await expect(lines(page)).toHaveCount(3);
  await expect(summary(page)).toContainText(/Los Tacos No\. 1 −\$90\.00 · \w+ \d+ → split 3 with Alex and Sam \(you \$30\.00 · Alex \$30\.00 · Sam \$30\.00\)/);
  await expect(page.getByTestId("what-changes")).toContainText("Your spend in December 2026");
  await expect(page.getByTestId("confirm")).toHaveText("Save 3");
  await screenshot(page, testInfo, "review-summary");
  // Not sure of Jordan's yet: open it from its line and Discard it (To do again); the header's Save is then 2.
  await lines(page).filter({ hasText: "Jordan Lee" }).getByRole("button").click();
  await page.getByTestId("draft-note").getByRole("button", { name: "Discard" }).click();
  await draftsLanded(page);
  // U7: one tap saves both, and what it saved is the confirmation, with Undo.
  await page.getByTestId("save-all").click();
  const saved = page.getByTestId("review-saved");
  await expect(saved.getByRole("status")).toHaveText("2 saved");
  await expect(saved.getByTestId("summary-line")).toHaveCount(2);
  await expect(saved.getByTestId("what-changes")).toContainText("Your spend in December 2026");
  await expect(saved.getByTestId("undo-save")).toBeVisible();
  await screenshot(page, testInfo, "review-saved");
  await saved.getByTestId("keep-reviewing").click();
  // Jordan's again, with its category: a draft another device will find.
  await expect(card(page)).toContainText("Jordan Lee");
  await page.getByTestId("card-category").click();
  await page.getByRole("option", { name: "Gifts" }).first().click();
  await main(page).click();
  await draftsLanded(page);

  // The split is saved, with history.
  await open(page, `/activity/${ids.rows["tacos-new"]}`);
  await expect(page.getByText("Sam Park").first()).toBeVisible();

  // Another device (a new browser, signed in as the same account): the Jordan draft is there.
  const other = await browser.newContext({ storageState: workerAccount, baseURL: testInfo.project.use.baseURL ?? "" });
  try {
    const second = await other.newPage();
    await open(second, "/review");
    await expect(second.getByTestId("card-slot")).toBeVisible();
    await open(second, "/review?summary=1");
    await expect(second.getByTestId("summary-line")).toHaveCount(1);
    await expect(second.getByTestId("summary-line")).toContainText(/Jordan Lee −\$[\d.]+ · \w+ \d+ → just you · Gifts/);
    await second.getByRole("button", { name: /Keep reviewing/ }).click();
    await draftTheRest(second);
    await second.getByTestId("confirm").click();
    await expect(second.getByTestId("review-saved")).toBeVisible();
    await expect(second.getByTestId("confirmed-lines")).toContainText(/Jordan Lee −\$[\d.]+ · \w+ \d+ → just you · Gifts/);
    await screenshot(second, testInfo, "review-caught-up");
  } finally {
    await other.close();
  }
  await open(page, "/");
  await expect(page.getByTestId("review-bar")).toHaveCount(0);
});

test("M6 on a laptop: 1–9 pick people, ↵ next, ← back, → skip, Esc close; the queue's cards open; R on Home starts", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "keys are for the laptop");
  await withSplitHistory(page, workerEmail);
  await page.keyboard.press("r");
  await page.waitForURL("**/review");
  const column = page.getByRole("complementary", { name: "Queue" });
  await expect(column.getByRole("button", { name: /Los Tacos/ }).first()).toHaveAttribute("aria-current", "step");

  await page.keyboard.press("2");
  await expect(main(page)).toHaveText(/Split 3 ways · Next/);
  await page.keyboard.press("Enter");
  await expect(card(page)).toContainText("Jordan Lee");
  await page.keyboard.press("ArrowLeft");
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(page.getByTestId("draft-note")).toBeVisible();
  // In a text field, ↵ on Back to card goes back to the card.
  await page.keyboard.press("ArrowRight");
  await expect(card(page)).toContainText("Jordan Lee");
  await page.getByTestId("face-amount").first().click();
  await page.getByRole("button", { name: "Back to card" }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toContainText("Who was this for?");
  // M: just me, drafted; the next card.
  await page.keyboard.press("m");
  await expect(card(page)).toContainText("Alex Chen paid you");
  await column.getByRole("button", { name: /Zelle from Alex Chen/ }).click();
  await expect(card(page)).toContainText("Alex Chen paid you · Zelle");
  await page.keyboard.press("Escape");
  await page.waitForURL((url) => url.pathname === "/");
});

test("P2 P40 the card's custom amounts add up by themselves: yours is the rest as you type theirs; typed yours, what's left to place goes on you in one tap", async ({ page, workerEmail }) => {
  await withSplitHistory(page, workerEmail);
  await open(page, "/review");
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await page.getByTestId("face-amount").first().click();
  const amounts = page.getByRole("region", { name: /^Amounts for/ });
  await expect(amounts.getByText("the rest")).toBeVisible();
  await expect(page.getByTestId("split-balance")).toContainText("Adds up to");
  const yours = page.getByLabel("Your share");
  const before = Number(await yours.inputValue());
  const alex = page.getByLabel("Alex Chen's share");
  const his = Number(await alex.inputValue());
  // Alex's share down $5.00: yours takes it, as you type, and it still adds up.
  await alex.fill((his - 5).toFixed(2));
  await expect(yours).toHaveValue((before + 5).toFixed(2));
  await expect(page.getByTestId("split-balance")).toContainText("Adds up to");
  // Type yours: now you're not the rest, and the gap is said, with a way to put it on you.
  await yours.fill("1.00");
  await expect(amounts.getByText("the rest")).toHaveCount(0);
  await expect(page.getByTestId("split-balance")).toContainText(`$${(before + 4).toFixed(2)} left to place`);
  await main(page).click();
  await expect(page.getByTestId("split-balance").getByRole("alert")).toHaveText(`$${(before + 4).toFixed(2)} left to place`);
  await page.getByRole("button", { name: "Put it on me" }).click();
  await expect(yours).toHaveValue((before + 5).toFixed(2));
  await main(page).click();
  await expect(page.getByTestId("save-all")).toHaveText("Save 1");
});

test("R8 one count everywhere: the header, Home's bar and the laptop nav say the same", async ({ page, workerEmail }, testInfo) => {
  await withSplitHistory(page, workerEmail);
  const home = Number(await page.getByTestId("to-review").innerText());
  if (!isPhone(testInfo)) await expect(page.getByTestId("nav-review-count")).toHaveText(String(home));
  await open(page, "/review");
  expect(await total(page)).toBe(home);
  // Drafting moves a card from to do to drafted; the count of cards left stays until you confirm.
  await main(page).click();
  await expect(page.getByTestId("save-all")).toHaveText("Save 1");
  expect(await total(page)).toBe(home);
  if (!isPhone(testInfo)) await expect(page.getByTestId("queue-counts")).toHaveText(`${home - 1} to do · 1 not saved yet`);
});

test("R2 a draft changed underneath asks for another look, and Next keeps it", async ({ page, workerEmail }) => {
  const ids = await withSplitHistory(page, workerEmail);
  // Los Tacos's own card (money left on payments is in To review too, so it isn't always the first).
  await open(page, `/review?row=${ids.rows["tacos-new"]}`);
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await main(page).click();
  // The draft lands on the server before you go elsewhere.
  await expect(page.getByTestId("save-all")).toHaveText("Save 1");
  await draftsLanded(page);
  // Los Tacos gets a category on its own screen.
  await open(page, `/activity/${ids.rows["tacos-new"]}`);
  await page.getByRole("button", { name: /^Category:/ }).first().click();
  await page.getByRole("option", { name: /Bars/ }).click();
  await expect(page.getByTestId("history-entry").first()).toContainText("Category");
  await open(page, `/review?row=${ids.rows["tacos-new"]}`);
  await expect(page.getByTestId("draft-note")).toContainText("Look again.");
  await expect(page.getByTestId("draft-note")).toContainText("changed somewhere else");
  await expect(slot(page)).toHaveAttribute("data-state", "look");
  await main(page).click();
  await expect(page.locator('[data-testid="review-screen"][aria-busy="true"]')).toHaveCount(0);
  await open(page, `/review?row=${ids.rows["tacos-new"]}`);
  await expect(slot(page)).toHaveAttribute("data-state", "drafted");
});

test("R9 a confirmed card leaves the laptop's list with a short exit, and the count drops", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "the list is the laptop's column");
  await withSplitHistory(page, workerEmail);
  await open(page, "/review");
  await main(page).click();
  const column = page.getByRole("complementary", { name: "Queue" });
  const before = await column.getByTestId("queue-card").count();
  await page.getByTestId("save-all").click();
  await expect(column.getByTestId("queue-card")).toHaveCount(before - 1);
  await expect(column.locator("[data-leaving]")).toHaveCount(0);
});

test("M7 the next card shows at once while the draft is on its way, worked out with that draft on top", async ({ page, workerEmail }) => {
  const ids = await withSplitHistory(page, workerEmail);
  await open(page, `/review?row=${ids.rows["tacos-new"]}`);
  // Slow every server action: the draft is still out when the next card shows.
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  await main(page).click();
  await expect(card(page)).toContainText("Jordan Lee", { timeout: 1_000 });
  await expect(page.getByTestId("save-all")).toHaveText("Save 1");
  await page.unrouteAll({ behavior: "wait" });
  await expect(page.locator('[data-testid="review-screen"][aria-busy="true"]')).toHaveCount(0, { timeout: 10_000 });
  // Saved on the server: a reload still has it.
  await open(page, `/review?row=${ids.rows["tacos-new"]}`);
  await expect(page.getByTestId("draft-note")).toContainText("Not saved yet.");
});

test("R11 Refund on a money-in card is the Refund sheet's own list of charges, and a pick is a draft that waits for Confirm", async ({ page, workerEmail }) => {
  const ids = await withSplitHistory(page, workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-alex-150"]}`);
  await page.getByRole("button", { name: "Something else" }).click();
  await page.getByRole("button", { name: "Refund" }).click();
  await expect(card(page)).toContainText("Refund of which charge?");
  // Enter here has no answer to give but a charge: it says so, and drafts nothing (not a payback from the list before).
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("alert")).toHaveText("Tap the charge it refunds.");
  await expect(page.getByTestId("save-all")).toHaveCount(0);
  const charges = page.getByRole("list", { name: "Charges" });
  await charges.getByTestId("pick-row").filter({ hasText: "Ticketmaster" }).click();
  // Drafted, not saved: the next card, and the summary says what it will do.
  await expect(page.getByTestId("save-all")).toHaveText("Save 1");
  await draftsLanded(page);
  await open(page, "/review?summary=1");
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toContainText(/Alex Chen \+\$150\.00 · \w+ \d+ → Refund of Ticketmaster/);
});

/** One step on a money-in card, and what must hold after it. */
/** "Who is this?" on money in: someone new, by the name typed. */
async function someoneNew(page: Page, name: string) {
  const who = page.getByTestId("who-is-this");
  await who.getByRole("searchbox", { name: "Find who sent it" }).fill(name);
  await who.getByRole("button", { name: `Add “${name}” as a new person` }).click();
  await expect(who).toContainText(`someone new, ${name}`);
}

type CardStep =
  | { do: "toggle last share" | "tick Whole Foods" | "leave the rest" | "Something else" | "open shares" | "Refund" | "Not a refund" | "Enter" | "Close" | "someone new sent it" }
  | { see: "shares" | "paidFor" | "refund"; whole?: "ticked" | "unticked"; lastShare?: "ticked" | "unticked" }
  | { alert: string | RegExp }
  | { drafted: RegExp | null };

test("R11 the money-in card's views, every way through: answers survive, and Enter drafts only the view on screen's", async ({ page, workerEmail }) => {
  test.setTimeout(240_000);
  const ids = await withSplitHistory(page, workerEmail);
  const heading = { shares: /^Is this Alex paying you back\?$/, paidFor: /^What did .* pay you back for\?$/, refund: /^Refund of which charge\?$/ };
  const wholeFoods = () => page.getByTestId("purchase").filter({ hasText: "Whole Foods" }).first().getByRole("checkbox");
  const lastShare = () => page.getByRole("list", { name: "Alex Chen's open shares" }).getByRole("checkbox").last();
  const run = async (row: string, steps: CardStep[]) => {
    await open(page, `/review?row=${row}`);
    for (const step of steps) {
      if ("do" in step) {
        if (step.do === "toggle last share") await lastShare().click();
        else if (step.do === "tick Whole Foods") await wholeFoods().click();
        // What the picks leave stays on the payment unless you say otherwise: Leave it, by the button, is already chosen.
        else if (step.do === "leave the rest") await expect(page.getByRole("radio", { name: "Leave it" })).toHaveAttribute("aria-checked", "true");
        else if (step.do === "Something else") await page.getByRole("button", { name: "Something else" }).click();
        else if (step.do === "open shares") await page.getByRole("button", { name: "Alex's open shares" }).click();
        else if (step.do === "Refund") await page.getByRole("button", { name: "Refund", exact: true }).click();
        else if (step.do === "Not a refund") await page.getByRole("button", { name: "Not a refund" }).click();
        else if (step.do === "someone new sent it") await someoneNew(page, "Riley Stone");
        else if (step.do === "Close") {
          await page.getByRole("button", { name: /^Close/ }).click();
          await page.waitForURL((url) => url.pathname === "/");
        }
        else {
          // The card's Enter, with nothing focused (in a field, the field keeps its keys).
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.keyboard.press("Enter");
        }
      } else if ("see" in step) {
        // Only the view on screen is visible; the others are kept (mounted) but hidden.
        for (const [v, h] of Object.entries(heading)) {
          const visible = page.getByRole("heading", { name: h });
          if (v === step.see) await expect(visible).toBeVisible();
          else await expect(visible).toBeHidden();
        }
        if (step.whole) await expect(wholeFoods()).toHaveAttribute("aria-checked", step.whole === "ticked" ? "true" : "false");
        if (step.lastShare) await expect(lastShare()).toHaveAttribute("aria-checked", step.lastShare === "ticked" ? "true" : "false");
      } else if ("alert" in step) {
        await expect(slot(page).getByRole("alert")).toHaveText(step.alert);
      } else {
        await draftsLanded(page);
        if (step.drafted === null) {
          // Still on the card: nothing drafted anywhere. Left it: reopen it, and it has no draft.
          if (new URL(page.url()).pathname === "/review") await expect(page.getByTestId("save-all")).toHaveCount(0);
          else {
            await open(page, `/review?row=${row}`);
            await expect(page.getByTestId("draft-note")).toHaveCount(0);
          }
        } else {
          await open(page, `/review?row=${row}`);
          await expect(page.getByTestId("draft-note")).toContainText(step.drafted);
          await page.getByRole("button", { name: "Discard" }).click();
          await draftsLanded(page);
        }
      }
    }
  };
  const paths: { name: string; row: string; steps: CardStep[] }[] = [
    {
      name: "Alex owes: shares (one ticked) → paid back for (Whole Foods) → refund → back → shares → Enter drafts the shares",
      row: ids.rows["venmo-alex-150"] ?? "",
      steps: [
        // Nothing ticked for you (X2): Enter has nothing to link yet, and says so.
        { see: "shares", lastShare: "unticked" },
        { do: "Enter" },
        { alert: "Tick a share it paid back, or choose Something else." },
        { drafted: null },
        { do: "toggle last share" },
        { do: "Something else" },
        { do: "tick Whole Foods" },
        { do: "Refund" },
        { see: "refund" },
        { do: "Enter" },
        { alert: "Tap the charge it refunds." },
        { drafted: null },
        { do: "Not a refund" },
        { see: "paidFor", whole: "ticked" },
        { do: "open shares" },
        { see: "shares", lastShare: "ticked" },
        { do: "Enter" },
        { drafted: /You answered: (?!.*Whole Foods)/ },
      ],
    },
    {
      name: "Alex owes: paid back for (Whole Foods) → shares → refund → back → paid back for → Enter drafts what it paid back for",
      row: ids.rows["zelle-alex-110"] ?? "",
      steps: [
        { do: "Something else" },
        { do: "tick Whole Foods" },
        { do: "open shares" },
        { see: "shares" },
        { do: "Refund" },
        { do: "Not a refund" },
        { see: "shares" },
        { do: "Something else" },
        { see: "paidFor", whole: "ticked" },
        // Whole Foods doesn't cover all $110.00: the rest stays on the payment (Leave it, by the button), so Enter drafts it.
        { do: "leave the rest" },
        { do: "Enter" },
        { drafted: /Whole Foods/ },
      ],
    },
    {
      name: "Alex owes: tick a share, then leave from what it paid back for: leaving keeps that view's answer, never the shares",
      row: ids.rows["venmo-alex-150"] ?? "",
      steps: [
        { do: "toggle last share" },
        { do: "Something else" },
        { do: "tick Whole Foods" },
        // Whole Foods alone doesn't cover it: the rest stays on the payment, so leaving keeps this view's answer.
        { do: "leave the rest" },
        { do: "Close" },
        { drafted: /Whole Foods/ },
      ],
    },
    {
      // X1 X8: with no one said, Enter answers only the view on screen: Refund's asks for a charge; back on the card,
      // a payback waiting for who sent it asks who (the deposit is a Payback, as Activity says), drafting nothing.
      name: "no one said yet: refund → Enter says to tap a charge and drafts nothing; Not a refund → Enter asks who sent it",
      row: ids.rows["deposit"] ?? "",
      steps: [
        { do: "Refund" },
        { see: "refund" },
        { do: "Enter" },
        { alert: "There's no charge to pick here: tap Not a refund." },
        { drafted: null },
        { do: "Not a refund" },
        { do: "Enter" },
        { alert: "Say who sent it first, or tap Income or a gift" },
        { drafted: null },
      ],
    },
    {
      name: "nobody owes: paid back for (Whole Foods) → refund (no charge to pick) → back → Enter drafts what it paid back for",
      row: ids.rows["deposit"] ?? "",
      steps: [
        // A bank deposit names no one: say who sent it first (someone new, who owes nothing).
        { do: "someone new sent it" },
        { see: "paidFor", whole: "unticked" },
        { do: "tick Whole Foods" },
        { do: "Refund" },
        { see: "refund" },
        { do: "Enter" },
        { alert: "There's no charge to pick here: tap Not a refund." },
        { drafted: null },
        { do: "Not a refund" },
        { see: "paidFor", whole: "ticked" },
        { do: "leave the rest" },
        { do: "Enter" },
        { drafted: /You answered: Whole Foods/ },
      ],
    },
  ];
  for (const path of paths) {
    await test.step(path.name, () => run(path.row, path.steps));
  }
});

test("R11 two payments from someone new: the second card answers them by name, and Confirm makes them once and saves both", async ({ page, workerEmail }) => {
  const { stdout } = await runDecember(workerEmail, "--new-sender");
  const ids = JSON.parse(stdout) as DecemberIds;
  await addRows(page, [{ account: "Venmo", amount: 2000, name: "Sean Diaz", date: "2026-12-29" }]);
  // First card: Sean's $47.00 paid for Island Grind (Sean is new: this draft plans him).
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  await page.getByTestId("who-is-this").getByRole("button", { name: "Add “Sean Diaz” as a new person" }).click();
  await page.getByTestId("purchase").filter({ hasText: "Island Grind" }).getByRole("checkbox").click();
  await main(page).click();
  await draftsLanded(page);
  // Second card: Sean's $20.00. His share from the first card exists only in that plan, so it isn't offered: the card asks what it paid for.
  await open(page, "/review");
  await page.getByTestId("save-all").waitFor();
  const queueList = await queue(page, isPhone(test.info()));
  await queueList.getByTestId("queue-card").filter({ hasText: "Sean Diaz" }).filter({ hasText: "$20.00" }).getByRole("button").click();
  // Sean isn't saved yet (only the first card's draft plans him), so Tab can't know him: he's added by name again.
  await page.getByTestId("who-is-this").getByRole("button", { name: "Add “Sean Diaz” as a new person" }).click();
  await expect(card(page)).toContainText("What did Sean pay you back for?");
  await page.getByTestId("purchase").filter({ hasText: "Whole Foods" }).first().getByRole("checkbox").click();
  await main(page).click();
  await draftsLanded(page);
  // Save these two: both saved, none refused; one Sean in People.
  await open(page, "/review");
  await expect(page.getByTestId("save-all")).toHaveText("Save 2");
  await page.getByTestId("save-all").click();
  await expect(page.getByTestId("review-saved").getByRole("status")).toHaveText("2 saved");
  await expect(page.getByTestId("review-notice")).toHaveCount(0);
  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Sean Diaz" })).toHaveCount(1);
});

// A keyboard can tick and answer before the next frame (Space, then Enter): the answer is the one with that tick, never
// the card as it was a render ago. Each case changes something and answers in one go, with nothing in between.
for (const how of ["Enter", "the main button"] as const) {
  const answer = how === "Enter" ? "blur-enter" : "main";
  test(`R11 ${how} right after a tick, in the same moment, answers with that tick (money in): the card never reads a stale answer`, async ({ page, workerEmail }) => {
    const ids = await withSplitHistory(page, workerEmail);
    // The made-up Mobile deposit (+$500.00): what did it pay back for? Tick Whole Foods and answer, in one go.
    await open(page, `/review?row=${ids.rows["deposit"]}`);
    await someoneNew(page, "Riley Stone");
    await page.evaluate((answer) => {
      ([...document.querySelectorAll('[data-testid="purchase"]')].find((l) => /Whole Foods/.test(l.textContent ?? ""))?.querySelector('[role="checkbox"]') as HTMLElement | null)?.click();
      if (answer === "main") return (document.querySelector("[data-testid=main-action]") as HTMLElement | null)?.click();
      (document.activeElement as HTMLElement | null)?.blur();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    }, answer);
    await draftsLanded(page);
    await open(page, `/review?row=${ids.rows["deposit"]}`);
    await expect(page.getByTestId("draft-note")).toContainText(/You answered: Whole Foods \$86\.40/);
  });

  test(`R11 ${how} right after a face, in the same moment, answers with that face (a split): the card never reads a stale answer`, async ({ page, workerEmail }) => {
    await withSplitHistory(page, workerEmail);
    // Los Tacos, Alex pre-ticked: tap Sam and answer at once.
    await open(page, "/review");
    await expect(card(page)).toContainText("Los Tacos No. 1");
    const rowId = await slot(page).getAttribute("data-row-id");
    await page.evaluate((answer) => {
      (document.querySelector("[role=checkbox][aria-label^='Sam Park']") as HTMLElement | null)?.click();
      if (answer === "main") return (document.querySelector("[data-testid=main-action]") as HTMLElement | null)?.click();
      (document.activeElement as HTMLElement | null)?.blur();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    }, answer);
    await draftsLanded(page);
    await open(page, `/review?row=${rowId}`);
    await expect(page.getByTestId("draft-note")).toContainText(/You answered: split 3 with Alex and Sam/);
  });
}
