import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, screenshot, test } from "./december";

/**
 * Money someone sent that isn't counted yet (AA7, AA8): the Link sheet titled by the payment, the one control for
 * what's left in its footer next to Save, and Keep it as income from the row's screen. At phone and laptop size, on a
 * fresh made-up December.
 */

test.describe.configure({ timeout: 90_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
const save = (page: Page) => page.getByRole("button", { name: /^Save$/ });
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();

test("AA7 part of a payment linked: the footer says what's left with Leave it, and Save saves in one tap; the old controls are gone", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  // Titled by the payment, where it came from under it.
  await expect(page.getByRole("heading", { level: 1, name: "What was Alex's $150.00 for?" })).toBeVisible();
  await expect(page.getByTestId("link-from")).toContainText("From Alex's $150.00");
  // Nothing ticked: Keep it is the one way to count it as income; the footer says what Alex owes you.
  await expect(page.getByTestId("keep-it")).toContainText("Keep it: count the $150.00 as income");
  await expect(page.getByTestId("owes-after")).toContainText("Alex owes you");
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await expect(page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByTestId("pays")).toHaveText("Pays it off");
  await page.getByTestId("purchase").filter({ hasText: "Whole Foods" }).first().getByRole("checkbox").click();
  // Ticked: the footer asks what the rest is, Leave it to start, and says what Alex owes after Save.
  await expect(page.getByTestId("rest-left")).toHaveText("$23.60 left on the payment");
  await expect(page.getByRole("radio", { name: "Leave it" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("owes-after")).toContainText("After Save, Alex owes you");
  await expect(page.getByTestId("keep-it"), "one control for the rest at a time").toHaveCount(0);
  // The old ways are gone: no checkbox under the list, no second "left as income" row.
  await expect(page.getByText(/Leave the \$[\d.]+ on the payment/)).toHaveCount(0);
  await expect(page.getByText(/Count the \$[\d.]+ left as income/)).toHaveCount(0);
  await expect(save(page)).toBeInViewport();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "link-rest-footer", { fullPage: false });
  await save(page).click();
  await saved(page, "Alex paid you back $126.40 for 2 purchases · $23.60 left on the payment");
  await expect(page.getByTestId("linked")).toHaveCount(2);
  // What's left is still Alex's money, still asked about: the title says what's left now.
  await expect(page.getByRole("heading", { level: 1, name: "What was Alex's $23.60 for?" })).toBeVisible();
  await expect(page.getByTestId("link-from")).toContainText("$23.60 left of Alex's $150.00");
});

test("AA7 Count it as income: the rest after the picks is saved as income with them, in one tap", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-160"]}/link`);
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await expect(page.getByTestId("rest-left")).toBeVisible();
  await page.getByRole("radio", { name: "Count it as income" }).click();
  await save(page).click();
  await saved(page, /left counts as income/);
  // Counted as income, so it isn't waiting to be linked anywhere.
  await open(page, `/activity/${december.rows["venmo-alex-160"]}`);
  await expect(page.getByText("Not linked yet")).toHaveCount(0);
});

test("AA8 Keep it as income from the row's screen: one tap, Undo brings it back", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["venmo-alex-100"]}`);
  await expect(page.getByText("Not linked yet")).toBeVisible();
  const keep = page.getByTestId("keep-as-income");
  await expect(keep).toHaveText("Keep $100.00 as income");
  await screenshot(page, testInfo, "row-keep-as-income");
  await keep.click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expect(page.getByText("Not linked yet")).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Not linked yet")).toBeVisible();
});
