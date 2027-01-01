import type { Page } from "@playwright/test";

import { draftsLanded, expect, expectFitsWidth, isPhone, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * To review's card layout (W7–W12): a To review tab on the phone with its count, the day first on the card, skipped
 * cards last for the sitting, one face order, More options back to To review, one counter, dates in the list, and
 * keys that match the card. Fake December only.
 */
test.describe.configure({ timeout: 150_000 });

const card = (page: Page) => page.getByTestId("review-card");
const slot = (page: Page) => page.getByTestId("card-slot");
const main = (page: Page) => page.getByTestId("main-action");

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test("W7 the phone's bar has To review with the queue's count, one tap from anywhere", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "the phone's bottom bar");
  await open(page, "/activity");
  const bar = page.getByRole("navigation", { name: "Main" });
  const count = await page.getByTestId("tab-review-count").innerText();
  // Five places, no more: Accounts & settings is the gear in Home's header.
  // Five places, each named as it reads: To review with its count, "To review, 17 to do".
  const names = await bar.getByRole("link").evaluateAll((links) => links.map((l) => l.getAttribute("aria-label") ?? l.textContent ?? ""));
  expect(names).toEqual(["Home", "Activity", `To review, ${count} to do`, "People", "Insights"]);
  await expect(bar.getByRole("link", { name: `To review, ${count} to do`, exact: true })).toBeVisible();
  await open(page, "/");
  await expect(page.getByTestId("tab-review-count")).toHaveText(await page.getByTestId("to-review").innerText());
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "review-tab", { fullPage: false });
  await bar.getByRole("link", { name: /^To review, \d+ to do$/ }).click();
  await page.waitForURL((url) => url.pathname === "/review");
  // On To review itself, one card at a time: no bar.
  await expect(bar).toHaveCount(0);
});

test("W8 W12 the card says its day first and its account short; one counter; the keys are the card's own", async ({ page }, testInfo) => {
  await open(page, "/review");
  await expect(card(page)).toBeVisible();
  const meta = card(page).locator("h2 + p");
  await expect(meta).toHaveText(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (Nov|Dec) \d+ · (Chase ··\d{4}|Venmo)$/);
  // One counter: no "Card 1 of", no progress bar.
  await expect(page.getByText(/^Card \d+ of \d+$/)).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  if (isPhone(testInfo)) await expect(page.getByTestId("review-progress")).toHaveText(/^\d+ to do/);
  else {
    await expect(page.getByTestId("review-progress")).toBeHidden();
    // The list beside says each card's day.
    await expect(page.getByTestId("queue-card").first()).toContainText(/(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (Nov|Dec) \d+/);
    // As many number keys as faces show (the made-up December's three friends), never "1–9" for three.
    await expect(page.getByTestId("key-hints")).toContainText("1–3 pick people");
  }
  await screenshot(page, testInfo, "review-card-head", { fullPage: false });
});

test("W12 a money-in card with no shares to tick never says 1–9 tick shares", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "keys are a laptop's");
  const { stdout } = await runDecember(workerEmail, "--new-sender");
  const ids = JSON.parse(stdout) as DecemberIds;
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  await expect(page.getByTestId("key-hints")).toHaveText("↵ next · N income or a gift · T transfer · ← back · → skip · Esc close");
  // Alex owes: his shares, and the keys to tick them.
  await open(page, `/review?row=${ids.rows["venmo-alex-150"]}`);
  await expect(page.getByTestId("key-hints")).toContainText(/^1(–\d)? tick/);
});

test("W9 Skip sends a card after the rest for the sitting, marked Skipped; coming back starts on the next one", async ({ page }, testInfo) => {
  await open(page, "/review");
  const first = await slot(page).getAttribute("data-row-id");
  await page.getByRole("button", { name: /^Skip/ }).click();
  const second = await slot(page).getAttribute("data-row-id");
  expect(second).not.toBe(first);
  // ← right after → goes back to the card you skipped, though it now waits last; → skips it again.
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(slot(page)).toHaveAttribute("data-row-id", first ?? "");
  await page.getByRole("button", { name: /^Skip/ }).click();
  await expect(slot(page)).toHaveAttribute("data-row-id", second ?? "");
  // Close and come back (a reload too): the skipped one isn't first again.
  await open(page, "/review");
  await expect(slot(page)).toHaveAttribute("data-row-id", second ?? "");
  // The list has it last, saying Skipped.
  const list = isPhone(testInfo) ? (await page.getByTestId("review-progress").click(), page.getByRole("dialog", { name: "To review" })) : page.getByRole("complementary", { name: "Queue" });
  const last = list.getByTestId("queue-card").last();
  await expect(last).toHaveAttribute("data-row-id", first ?? "");
  await expect(last).toContainText("Skipped");
  // Opened on purpose from the list, it isn't skipped any more.
  await last.getByRole("button").click();
  await expect(slot(page)).toHaveAttribute("data-row-id", first ?? "");
  const again = isPhone(testInfo) ? (await page.getByTestId("review-progress").click(), page.getByRole("dialog", { name: "To review" })) : page.getByRole("complementary", { name: "Queue" });
  await expect(again.locator(`[data-testid="queue-card"][data-row-id="${first}"]`)).not.toContainText("Skipped");
});

test("W10 the faces keep one order from card to card, most split with first; a card picked from the list takes Enter", async ({ page }, testInfo) => {
  await open(page, "/review");
  const faces = async () => {
    await expect(page.getByTestId("faces-order")).toHaveText("Most split with first");
    return page.getByTestId("review-card").locator("[data-face]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? e.textContent ?? ""));
  };
  // Find two money-out cards in a row and compare their faces.
  const seen: string[][] = [];
  for (let i = 0; i < 12 && seen.length < 2; i++) {
    if (await page.getByTestId("faces-order").isVisible()) seen.push(await faces());
    await page.getByRole("button", { name: /^Skip/ }).click();
  }
  expect(seen).toHaveLength(2);
  expect(seen[1]?.slice(0, 3)).toEqual(seen[0]?.slice(0, 3));
  if (isPhone(testInfo)) return;
  // Laptop: click a card in the list, then Enter answers that card (not the list item again).
  const column = page.getByRole("complementary", { name: "Queue" });
  // A money-out card, still to do (↵ there answers "Just me" or the split the faces show).
  const pick = column.locator('[data-testid="queue-card"][data-state="todo"]').filter({ hasText: /Lilia/ }).first();
  const id = await pick.getAttribute("data-row-id");
  await pick.getByRole("button").click();
  await expect(slot(page)).toHaveAttribute("data-row-id", id ?? "");
  await expect(card(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await draftsLanded(page);
  await expect(column.locator(`[data-testid="queue-card"][data-row-id="${id}"]`)).toHaveAttribute("data-state", "drafted");
});

test("W11 More options for this payment goes back to To review, to the same card", async ({ page }) => {
  await open(page, "/review");
  const id = await slot(page).getAttribute("data-row-id");
  await page.getByRole("link", { name: "More options for this payment" }).click();
  await page.waitForURL(/\/activity\//);
  const back = page.getByRole("main").getByRole("link", { name: "To review" });
  await expect(back).toBeVisible();
  await back.click();
  await page.waitForURL(/\/review/);
  await expect(slot(page)).toHaveAttribute("data-row-id", id ?? "");
  void main;
});

test("W13 T19 a Restaurants card at American Express: the category whole, bank's guess under it on a phone, the account short", async ({ page, workerEmail }, testInfo) => {
  const amex = JSON.parse((await runDecember(workerEmail, "--amex")).stdout) as DecemberIds;
  await open(page, `/review?row=${amex.rows["amex-don-angie"]}`);
  await expect(card(page).getByRole("heading", { name: "Don Angie" })).toBeVisible();
  await expect(card(page).locator("h2 + p")).toHaveText(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), Dec 30 · Amex ··1008$/);
  const name = page.getByTestId("card-category-name");
  const note = page.getByTestId("card-category-note");
  await expect(name).toHaveText("Restaurants");
  await expect(note).toHaveText("bank's guess");
  // Nothing on the card's head or its category is cut.
  const cut = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid="review-card"] h2, [data-testid="review-card"] h2 + p, [data-testid="card-category"] span'))
      .filter((el) => el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent ?? ""),
  );
  expect(cut).toEqual([]);
  const [nameBox, noteBox] = [await name.boundingBox(), await note.boundingBox()];
  // On a phone the note is a line under the name; on a laptop it sits beside it.
  if (isPhone(testInfo)) expect(noteBox?.y ?? 0).toBeGreaterThanOrEqual((nameBox?.y ?? 0) + (nameBox?.height ?? 0) - 1);
  else expect(Math.abs((noteBox?.y ?? 0) + (noteBox?.height ?? 0) / 2 - ((nameBox?.y ?? 0) + (nameBox?.height ?? 0) / 2))).toBeLessThanOrEqual(4);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "W13-review-category", { fullPage: false });
});
