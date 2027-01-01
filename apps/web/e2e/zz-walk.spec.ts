import type { Page } from "@playwright/test";

import { addRows } from "./seed-accounts";
import { expect, test, openPaidBack } from "./december";

// Walk-through only (not committed): every unlink flow as a first-time user, screenshots to /tmp/unlink/shots.
test.describe.configure({ timeout: 300_000 });

const shot = async (page: Page, name: string, project: string) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `/tmp/unlink/shots/${project}-${name}.png`, fullPage: true, animations: "disabled" });
};
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();

test("walk", async ({ page }, testInfo) => {
  const p = testInfo.project.name;
  const [pietros, venmo] = await addRows(page, [
    { account: "Chase Sapphire", amount: -6000, name: "Pietro's Pizzeria", date: "2026-12-20" },
    { account: "Venmo", amount: 2000, name: "Sam Park", date: "2026-12-22" },
  ]);
  await open(page, `/activity/${venmo}/link`);
  await shot(page, "01-link-sheet-before", p);
  await page.getByTestId("purchase").filter({ hasText: "Pietro's Pizzeria" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: /^Save$/ }).click();
  await saved(page, /Sam paid you back/);
  await shot(page, "02-link-sheet-linked", p);
  // The payment's own screen.
  await open(page, `/activity/${venmo}`);
  await shot(page, "03-payment-linked-to", p);
  await page.getByTestId("linked-to").getByRole("button", { name: /^Unlink/ }).click();
  await shot(page, "04-payment-question", p);
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "04-payment-question-night", p);
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByTestId("unlink-question").getByRole("button", { name: /wasn't in this/ }).click();
  await saved(page, "Saved");
  await shot(page, "05-payment-after-remove", p);
  await page.getByTestId("row-notice").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  // The purchase.
  await open(page, `/activity/${pietros}`);
  await shot(page, "06-purchase-paid-back-by", p);
  await page.getByTestId("paid-back-by").getByRole("button", { name: /^Unlink/ }).click();
  await shot(page, "07-purchase-question", p);
  await page.getByTestId("unlink-question").getByRole("button", { name: /^Just unlink/ }).click();
  await saved(page, "Saved");
  await shot(page, "08-purchase-after-just-unlink", p);
  await page.getByTestId("row-notice").getByRole("button", { name: "Undo" }).click();
  await saved(page, "Undone");
  // Sam's page.
  await open(page, "/people");
  await page.getByTestId("person").filter({ hasText: "Sam Park" }).click();
  await page.waitForLoadState("networkidle");
  await shot(page, "09-person", p);
  await openPaidBack(page);
  await page.locator('[data-testid="person-item"][data-kind="link"]').filter({ hasText: "Pietro" }).getByRole("button", { name: /^Unlink/ }).click();
  await shot(page, "10-person-question", p);
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "10-person-question-night", p);
  await page.emulateMedia({ colorScheme: "light" });
  // The type change.
  await open(page, `/activity/${venmo}`);
  await page.getByRole("radio", { name: "Income" }).click();
  await shot(page, "11-retype-links-off", p);
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "11-retype-links-off-night", p);
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByTestId("links-off").getByRole("button", { name: "Keep it a Payback" }).click();
  // The share sheet.
  const sam = (await page.evaluate(() => 0)) ?? 0;
  void sam;
  await open(page, `/activity/${pietros}`);
  await page.locator(`[data-testid="share"]`).filter({ hasText: "Sam Park" }).getByRole("link", { name: /^Sam Park$/ }).click();
  await page.waitForLoadState("networkidle");
  await shot(page, "12-share-sheet", p);
  await page.getByTestId("settled").getByRole("button", { name: /^Unlink/ }).click();
  await shot(page, "13-share-sheet-question", p);
  // Laptop: Activity with the row beside it.
  if (p === "laptop") {
    await open(page, "/activity");
    await page.getByText("Sam Park").first().click();
    await page.waitForLoadState("networkidle");
    await shot(page, "14-activity-beside", p);
  }
  expect(true).toBe(true);
});
