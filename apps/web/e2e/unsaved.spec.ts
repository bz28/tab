import type { Page } from "@playwright/test";

import { draftsLanded, expect, expectFitsWidth, isPhone, screenshot, test } from "./december";

/**
 * Answers not saved yet, wherever you look (U1–U6): an answer on a To review card is a draft that counts nowhere,
 * and every screen says so (the app-wide bar, Home's bar, the payment's row and its own screen, a person's page),
 * with Save. Numbers stay what's saved. Save's Undo puts the whole batch back, not saved yet.
 */
test.describe.configure({ timeout: 150_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** Jordan Lee −$30.00 split with Sam, answered on its card and not saved. */
async function splitJordanWithSam(page: Page, rowId: string) {
  await open(page, `/review?row=${rowId}`);
  const sam = page.getByRole("checkbox", { name: /^Sam Park/ });
  if ((await sam.getAttribute("aria-checked")) !== "true") await sam.click();
  await expect(page.getByTestId("main-action")).toHaveText(/Split 2 ways · Next/);
  await page.getByTestId("main-action").click();
  await draftsLanded(page);
}

test("U1 U2 U3 U4 U7 an answer not saved yet shows on Home, Activity, its row and the person, with numbers unchanged", async ({ page, december }, testInfo) => {
  const jordan = december.rows["venmo-to-jordan"] ?? "";
  const sam = december.people["sam"] ?? "";
  await open(page, "/");
  const spend = await page.getByTestId("your-spend").innerText();
  await open(page, `/people/${sam}`);
  const owes = await page.getByTestId("card-owes-you").textContent();
  await expect(page.getByTestId("unsaved-bar")).toHaveCount(0);

  await splitJordanWithSam(page, jordan);
  // Close lands on Home: its bar leads with what isn't saved, with Save; the numbers are what's saved.
  await page.getByRole("button", { name: /^Close/ }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("not-saved")).toHaveText("1");
  await expect(page.getByTestId("review-bar-save")).toBeVisible();
  await expect(page.getByTestId("your-spend")).toHaveText(spend);
  // Home's own bar says it: no second bar there.
  await expect(page.getByTestId("unsaved-bar")).toHaveCount(0);
  if (!isPhone(testInfo)) await expect(page.getByTestId("nav-not-saved")).toHaveText("1 not saved");

  // Activity: the app-wide bar, and the row's tag says what you answered.
  await open(page, "/activity");
  await expect(page.getByTestId("unsaved-count")).toHaveText("1 answer");
  const row = page.locator(`[data-testid="activity-row"][data-row-id="${jordan}"]`);
  await expect(row.getByTestId("row-unsaved")).toHaveText("Not saved yet: split 2 with Sam (you $15.00 · Sam $15.00) · No category");
  await expectFitsWidth(page);
  if (isPhone(testInfo)) {
    // Above the tabs, never behind them.
    const bar = await page.getByTestId("unsaved-bar").boundingBox();
    const tabs = await page.getByRole("navigation", { name: "Main" }).boundingBox();
    expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeLessThanOrEqual((tabs?.y ?? 0) + 1);
  }
  await screenshot(page, testInfo, "unsaved-activity", { fullPage: false });

  // The row's own screen: what you answered, Save and Discard, instead of what counts until you review it.
  await open(page, `/activity/${jordan}`);
  await expect(page.getByTestId("row-draft")).toContainText("You answered: split 2 with Sam (you $15.00 · Sam $15.00) · No category.");
  await expect(page.getByText("Until you review it, a payment counts as yours in the bank's category.")).toHaveCount(0);
  await screenshot(page, testInfo, "unsaved-row", { fullPage: false });

  // Sam's page: one answer about Sam, and what Sam owes is still what's saved.
  await open(page, `/people/${sam}`);
  await expect(page.getByTestId("person-unsaved")).toContainText("1 answer about Sam not saved yet");
  await expect(page.getByTestId("card-owes-you")).toHaveText(owes ?? "");

  // U7: Save on the bar is one tap: it saves, and To review shows what it saved, naming the payment's amount and day.
  await page.getByTestId("unsaved-save").click();
  const saved = page.getByTestId("review-saved");
  await expect(saved.getByRole("status")).toHaveText("1 saved");
  await expect(saved.getByTestId("summary-line")).toHaveText(/^Jordan Lee −\$30\.00 · Dec \d+ → split 2 with Sam \(you \$15\.00 · Sam \$15\.00\) · No category$/);
  // The address lost ?save=1 at once: a reload saves nothing again.
  await expect(page).toHaveURL(/\/review$/);
});

test("U2 Discard on the row's screen takes the answer and its tag away, and Undo brings it back", async ({ page, december }) => {
  const jordan = december.rows["venmo-to-jordan"] ?? "";
  await splitJordanWithSam(page, jordan);
  await open(page, `/activity/${jordan}`);
  await page.getByTestId("row-draft-discard").click();
  await expect(page.getByTestId("row-draft")).toHaveCount(0);
  await expect(page.getByTestId("row-notice")).toContainText("Discarded");
  await expect(page.getByText("Until you review it, a payment counts as yours in the bank's category.")).toBeVisible();
  await expect(page.getByTestId("unsaved-bar")).toHaveCount(0);
  await page.getByTestId("row-notice").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("row-draft")).toContainText("split 2 with Sam");
  await page.getByTestId("row-draft-discard").click();
  await expect(page.getByTestId("row-draft")).toHaveCount(0);
  // On the server once it says so: then a reload has it too.
  await expect(page.getByTestId("row-notice")).toContainText("Discarded");
  await open(page, "/activity");
  await expect(page.getByTestId("row-unsaved")).toHaveCount(0);
});

test("U2 Save on the row's screen saves just that answer: the split counts, and the bar goes", async ({ page, december }) => {
  const jordan = december.rows["venmo-to-jordan"] ?? "";
  await splitJordanWithSam(page, jordan);
  await open(page, `/activity/${jordan}`);
  await page.getByTestId("row-draft-save").click();
  await expect(page.getByTestId("row-notice")).toContainText("Saved");
  await expect(page.getByTestId("row-draft")).toHaveCount(0);
  await expect(page.getByTestId("unsaved-bar")).toHaveCount(0);
  await expect(page.getByTestId("history-entry").first()).toContainText("Split");
});

test("U6 U7 one tap on Save says 'N saved' with Undo, which puts every answer back, not saved yet, and the numbers back", async ({ page, december }, testInfo) => {
  const jordan = december.rows["venmo-to-jordan"] ?? "";
  await open(page, "/");
  const spend = await page.getByTestId("your-spend").innerText();
  await splitJordanWithSam(page, jordan);
  // The next card, answered plainly: money in Tab ticks nothing on (Link · Next) is Income or a gift.
  const main = page.getByTestId("main-action");
  if (/^(Link · Next|Who is this\?)/.test(await main.innerText())) await page.getByRole("button", { name: /^Income or a gift/ }).click();
  else await main.click();
  await draftsLanded(page);
  // U7: one tap on the header's Save saves both; what it saved is the confirmation, with Undo.
  await page.getByTestId("save-all").click();
  const saved = page.getByTestId("review-saved");
  await expect(saved.getByRole("status")).toHaveText("2 saved");
  await expect(saved.getByTestId("summary-line")).toHaveCount(2);
  await screenshot(page, testInfo, "unsaved-saved", { fullPage: false });
  await saved.getByTestId("undo-save").click();
  await expect(page.getByTestId("review-notice")).toContainText("Undone: 2 not saved yet");
  await expect(page.getByTestId("summary-line")).toHaveCount(2);
  await open(page, "/");
  await expect(page.getByTestId("your-spend")).toHaveText(spend);
  await expect(page.getByTestId("not-saved")).toHaveText("2");
});

test("U2 a payment changed since you answered: its screen sends you to look again, with no Save or Discard", async ({ page, december }) => {
  const jordan = december.rows["venmo-to-jordan"] ?? "";
  await splitJordanWithSam(page, jordan);
  // Changed on its own screen after you answered: look again.
  await open(page, `/activity/${jordan}`);
  await page.getByRole("button", { name: /^Category:/ }).first().click();
  await page.getByRole("option", { name: /Bars/ }).click();
  await expect(page.getByTestId("history-entry").first()).toContainText("Category");
  await open(page, `/activity/${jordan}`);
  await expect(page.getByTestId("row-draft")).toContainText("Look again.");
  await expect(page.getByTestId("row-draft-save")).toHaveCount(0);
  await expect(page.getByTestId("row-draft-discard")).toHaveCount(0);
  await page.getByTestId("row-draft").getByRole("link", { name: "Look at it" }).click();
  await page.waitForURL(/\/review\?row=/);
  await expect(page.getByTestId("draft-note")).toContainText("Look again.");
});

test("U2 a payback whose share only another answer's split makes is saved with it, from the summary: never alone from its screen", async ({ page, december }) => {
  const venmo = december.rows["venmo-sam-jan2"] ?? "";
  // Jordan Lee −$30.00 split with Sam, then Sam's $70.00 ticks his new share of it: both answers, neither saved.
  await splitJordanWithSam(page, december.rows["venmo-to-jordan"] ?? "");
  await open(page, `/review?row=${venmo}`);
  const shares = page.getByRole("list", { name: "Sam Park's open shares" });
  for (const box of await shares.getByRole("checkbox").all()) if ((await box.getAttribute("aria-checked")) === "true") await box.click();
  await shares.getByRole("checkbox", { name: /Jordan Lee/ }).click();
  await page.getByTestId("main-action").click();
  await draftsLanded(page);
  await open(page, `/activity/${venmo}`);
  await expect(page.getByTestId("row-draft")).toContainText("It pays a share your answer on Jordan Lee makes, so they save together");
  // No Save that could write one without the other: the summary saves them together.
  await expect(page.getByTestId("row-draft-save")).toHaveCount(0);
  await page.getByTestId("row-draft-together").click();
  await page.waitForURL(/\/review\?summary=1/);
  await expect(page.getByTestId("summary-line")).toHaveCount(2);
  await expect(page.getByTestId("confirm")).toHaveText("Save 2");
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("review-saved").getByRole("status")).toHaveText("2 saved");
});

const WHAT_COUNTS = "Until you review it, a payment counts as yours in the bank's category. Your answers change the numbers when you save.";

test("U8 one true sentence about what counts, the same on Home, To review's note, a payment's screen and the summary", async ({ page, december }) => {
  await page.addInitScript(() => window.localStorage.removeItem("tab.review-intro.seen"));
  await open(page, "/");
  await expect(page.getByTestId("what-counts")).toHaveText(WHAT_COUNTS);
  await open(page, "/review");
  await expect(page.getByTestId("review-intro")).toContainText(WHAT_COUNTS);
  await expect(page.getByTestId("review-intro")).not.toContainText("Nothing counts");
  await open(page, `/activity/${december.rows["venmo-to-jordan"]}`);
  await expect(page.getByRole("main")).toContainText("Until you review it, a payment counts as yours in the bank's category.");
  await splitJordanWithSam(page, december.rows["venmo-to-jordan"] ?? "");
  await open(page, "/review?summary=1");
  await expect(page.getByTestId("review-summary")).toContainText("Your answers change the numbers when you save.");
  await expect(page.getByTestId("review-summary")).not.toContainText("Nothing below counts");
});

test("U9 leaving with answers not saved yet never asks: they're kept on the server", async ({ page, december }) => {
  await splitJordanWithSam(page, december.rows["venmo-to-jordan"] ?? "");
  let asked = false;
  page.on("dialog", (d) => {
    asked = true;
    void d.accept();
  });
  await page.goto("/activity");
  await page.waitForLoadState("networkidle");
  expect(asked).toBe(false);
  await expect(page.getByTestId("unsaved-count")).toHaveText("1 answer");
});

test("U11 Save from Home's bar: Keep reviewing says how many are left after the save, the same number the To review tab shows", async ({ page, december }, testInfo) => {
  const jordan = december.rows["venmo-to-jordan"] ?? "";
  await open(page, "/");
  const before = Number(await page.getByTestId(isPhone(testInfo) ? "tab-review-count" : "nav-review-count").innerText());
  await splitJordanWithSam(page, jordan);
  await page.getByRole("button", { name: /^Close/ }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("review-bar-save").click();
  await expect(page.getByTestId("review-saved").getByRole("status")).toHaveText("1 saved");
  // Every read after the save has landed (a read of the screen from before it would put the saved card back here).
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("keep-reviewing")).toHaveText(`Keep reviewing · ${before - 1} left`);
  if (!isPhone(testInfo)) await expect(page.getByTestId("nav-review-count")).toHaveText(String(before - 1));
  // And To review, opened fresh, counts the same.
  await open(page, "/");
  await expect(page.getByTestId(isPhone(testInfo) ? "tab-review-count" : "nav-review-count")).toHaveText(String(before - 1));
});
