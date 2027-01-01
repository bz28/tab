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
    await column.locator('[data-testid="queue-card"]').filter({ hasNot: page.locator(`[data-row-id="${chase}"]`) }).first().getByRole("button").click();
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
