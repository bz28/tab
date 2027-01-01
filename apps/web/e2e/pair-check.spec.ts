import type { Page } from "@playwright/test";

import type { DecemberIds } from "./december";
import { draftsLanded, expect, expectFitsWidth, runDecember, screenshot, test } from "./december";

/**
 * D14: Chase's VENMO PAYMENT −$32.00, paired with Sam's −$32.00 Venmo, comes back from the bank at −$34.00. Tab keeps
 * the pair (the money counts once) and asks "Still the same money?", in To review and on the payment's own screen:
 * Keep paired, or Not the same money. Made-up December.
 */
test.describe.configure({ timeout: 150_000 });

async function withNewAmount(page: Page, email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--pair-amounts");
  return JSON.parse(stdout) as DecemberIds;
}

const ask = (page: Page) => page.getByTestId("pair-check-card");
const notice = (page: Page) => page.getByTestId("row-notice").getByRole("status");

test("D14 To review asks whether a pair whose amounts differ is still the same money, and Keep paired is an answer like any card's", async ({ page, workerEmail }, testInfo) => {
  const ids = await withNewAmount(page, workerEmail);
  const chase = ids.rows["chase-venmo-sushi"] ?? "";
  await page.goto(`/review?row=${chase}`);
  await page.waitForLoadState("networkidle");
  await expect(ask(page)).toBeVisible();
  await expect(page.getByTestId("pair-check-amounts")).toHaveText(/shows \$34\.00, .* shows \$32\.00\./);
  await expectFitsWidth(page);
  if (testInfo.project.name === "laptop") {
    // W12: its keys line has only the queue's keys (it has no ↵ of its own).
    await expect(page.getByTestId("key-hints")).toHaveText("← back · → skip · Esc close");
    // W10: picked from the list, it takes the keys like any card.
    const column = page.getByRole("complementary", { name: "Queue" });
    await column.locator(`[data-testid="queue-card"]:not([data-row-id="${chase}"])`).first().getByRole("button").click();
    await expect(page.getByTestId("card-slot")).not.toHaveAttribute("data-row-id", chase);
    await column.locator(`[data-testid="queue-card"][data-row-id="${chase}"]`).getByRole("button").click();
    await expect(ask(page)).toBeFocused();
  }
  await screenshot(page, testInfo, "pair-check-review", { fullPage: false });
  await ask(page).getByRole("button", { name: "Keep paired · Next" }).click();
  await draftsLanded(page);
  // Answered: the card moved on, and the answer waits, not saved yet, like every card's.
  await expect(page.getByTestId("card-slot")).not.toHaveAttribute("data-row-id", chase);
});

test("D14 on the payment's screen: Keep paired saves with Undo, and Not the same money counts each on its own", async ({ page, workerEmail }, testInfo) => {
  const ids = await withNewAmount(page, workerEmail);
  const chase = ids.rows["chase-venmo-sushi"] ?? "";
  await page.goto(`/activity/${chase}`);
  await page.waitForLoadState("networkidle");
  await expect(ask(page)).toBeVisible();
  await screenshot(page, testInfo, "pair-check-row", { fullPage: false });

  await ask(page).getByRole("button", { name: "Keep paired" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(ask(page)).toHaveCount(0);
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(notice(page)).toContainText("Undone");
  await expect(ask(page)).toBeVisible();

  await ask(page).getByRole("button", { name: "Not the same money" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(ask(page)).toHaveCount(0);
  // Unpaired: the Chase row is Spending again, no longer counted once.
  await expect(page.getByText("counted once")).toHaveCount(0);
});

/**
 * D15: Jordan's −$21.00 Venmo, paired by hand with Chase's pending VENMO PAYMENT −$21.00, whose pending row the bank
 * dropped on Dec 20 with nothing posted in its place. Eleven days on, the Venmo (the side still here) asks "Still the
 * same money?" in To review and on its own screen, light and dark, at phone and laptop size.
 */
async function withDroppedSide(email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--pair-dropped");
  return JSON.parse(stdout) as DecemberIds;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`D15 To review asks, on the Venmo, whether a pair whose pending side never went through is still the same money (${colorScheme})`, async ({ page, workerEmail }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    const ids = await withDroppedSide(workerEmail);
    const venmo = ids.rows["venmo-jordan-ramen"] ?? "";
    await page.goto(`/review?row=${venmo}`);
    await page.waitForLoadState("networkidle");
    await expect(ask(page)).toBeVisible();
    await expect(page.getByTestId("pair-check-amounts")).toHaveText("Chase Checking ··0193\u2019s pending $21.00 never went through.");
    await expectFitsWidth(page);
    await screenshot(page, testInfo, `pair-dropped-review${colorScheme === "dark" ? "-dark" : ""}`, { fullPage: false });
    await ask(page).getByRole("button", { name: "Keep paired · Next" }).click();
    await draftsLanded(page);
    await expect(page.getByTestId("card-slot")).not.toHaveAttribute("data-row-id", venmo);
  });
}

test("D15 on the Venmo's screen: Keep paired saves with Undo, and Not the same money counts it on its own", async ({ page, workerEmail }, testInfo) => {
  const ids = await withDroppedSide(workerEmail);
  const venmo = ids.rows["venmo-jordan-ramen"] ?? "";
  await page.goto(`/activity/${venmo}`);
  await page.waitForLoadState("networkidle");
  await expect(ask(page)).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "pair-dropped-row", { fullPage: false });

  await ask(page).getByRole("button", { name: "Keep paired" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(ask(page)).toHaveCount(0);
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(notice(page)).toContainText("Undone");
  await expect(ask(page)).toBeVisible();

  await ask(page).getByRole("button", { name: "Not the same money" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(ask(page)).toHaveCount(0);
});

/**
 * D15: the same pair, and Chase posts VENMO *JORDAN LEE −$21.00 a day later without naming the pending row. It could be
 * it, so it asks at once on that row, and until you answer both it and the Venmo are marked as counting twice.
 */
test("D15 a posted row the dropped one could be asks at once; both rows say they count twice until you answer", async ({ page, workerEmail }, testInfo) => {
  const { stdout } = await runDecember(workerEmail, "--pair-posted");
  const ids = JSON.parse(stdout) as DecemberIds;
  const posted = ids.rows["chase-venmo-ramen-posted"] ?? "";
  const venmo = ids.rows["venmo-jordan-ramen"] ?? "";
  await page.goto(`/review?row=${posted}`);
  await page.waitForLoadState("networkidle");
  const card = page.getByTestId("posted-as-card");
  await expect(card).toBeVisible();
  await expect(page.getByTestId("posted-as-words")).toHaveText("Chase Checking ··0193\u2019s pending $21.00 was dropped, and this $21.00 could be it.");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "posted-as-review", { fullPage: false });

  const twice = page.locator('[data-slot="row-badge"]', { hasText: "counts twice" });
  await page.goto(`/activity/${venmo}`);
  await page.waitForLoadState("networkidle");
  await expect(twice).toBeVisible();
  await page.goto(`/activity/${posted}`);
  await page.waitForLoadState("networkidle");
  await expect(card).toBeVisible();
  await expect(twice).toBeVisible();
  await screenshot(page, testInfo, "posted-as-row", { fullPage: false });
  await card.getByRole("button", { name: "It posted as this" }).click();
  await expect(notice(page)).toContainText("Saved");
  await expect(card).toHaveCount(0);
  await expect(twice).toHaveCount(0);
  // The Venmo no longer asks anything or counts twice: the pending row's place in the pair went to the posted one.
  await page.goto(`/activity/${venmo}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("pair-check-card")).toHaveCount(0);
  await expect(twice).toHaveCount(0);
});
