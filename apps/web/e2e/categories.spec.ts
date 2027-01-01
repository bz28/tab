import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, runDecember, screenshot, test } from "./december";

/**
 * Categories, end to end on the made-up December (section P of
 * docs/test_cases.md): archive asks where the bank's categories go, Merge is
 * always pressable and names what it does, Categories opens from Home and the
 * category picker, and its words are Tab's ("payments").
 */

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const categoryRow = (page: Page, name: string) => page.getByTestId("category-row").filter({ hasText: name });
const history = (page: Page) => page.getByTestId("history-entry");
const sheet = (page: Page) => page.getByRole("dialog");

test("P26 Merge is always pressable, says what's missing, and names what it does", async ({ page }, testInfo) => {
  await open(page, "/accounts/categories");
  await categoryRow(page, "Restaurants").click();
  await sheet(page).getByRole("button", { name: "Merge or archive" }).click();
  // Nothing picked yet: pressing it says what to do, nothing is merged.
  await sheet(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText("Pick a category to merge into");
  await sheet(page).getByLabel("Merge into").selectOption({ label: "Entertainment" });
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  const merge = sheet(page).getByRole("button", { name: /^Merge \d+ payments? into Entertainment$/ });
  await expect(merge).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "categories-merge-picked");
  await merge.click();
  await expect(categoryRow(page, "Restaurants")).toHaveCount(0);
  await expect(history(page).first()).toContainText("Merged: Restaurants → Entertainment");
});

test("P27 archiving Travel asks where the bank's Travel goes (No category unless you pick), and one Undo puts both back", async ({ page }, testInfo) => {
  await open(page, "/accounts/categories");
  await categoryRow(page, "Travel").click();
  await sheet(page).getByRole("button", { name: "Merge or archive" }).click();
  const moveTo = sheet(page).getByLabel(/1 bank category lands here\. Move it to/);
  await expect(moveTo.locator("option:checked")).toHaveText("No category");
  await expect(sheet(page).getByText("The bank's Travel: new payments go there. Payments already here keep theirs.")).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "categories-archive-asks");
  await moveTo.selectOption({ label: "Gifts" });
  await sheet(page).getByRole("button", { name: "Archive Travel" }).click();
  await expect(page.getByText(/Archived: kept on their payments/)).toBeVisible();
  // The bank's Travel now lands in Gifts, and the screen says so (never a stale "No category").
  await expect(page.getByLabel("Bank's Travel becomes").locator("option:checked")).toHaveText("Gifts");
  await expect(history(page).first()).toContainText("the bank's Travel now lands in Gifts");
  await history(page).first().getByRole("button", { name: /^Undo/ }).click();
  await expect(categoryRow(page, "Travel")).toBeVisible();
  await expect(page.getByLabel("Bank's Travel becomes").locator("option:checked")).toHaveText("Travel");
});

test("P28 Categories opens from Home's By category and from the category picker, and goes back where you were", async ({ page, december }) => {
  await open(page, "/?from=2026-12-01&to=2026-12-31");
  await page.getByRole("link", { name: "Edit categories" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
  await page.locator("header").getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/(\?.*)?$/);

  const rowId = december.rows["tickets"];
  await open(page, `/activity/${rowId}`);
  await page.getByRole("button", { name: /^Category: / }).click();
  await page.getByRole("link", { name: "Edit categories…" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
  await page.locator("header").getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(new RegExp(`/activity/${rowId}$`));
});

test("P29 Categories counts payments in Tab's words, and lists categories by name", async ({ page }) => {
  await open(page, "/accounts/categories");
  const rows = page.getByTestId("category-row");
  await expect(rows.first()).toBeVisible();
  const texts = await rows.allInnerTexts();
  for (const t of texts) expect(t).toMatch(/\d+ payments?$/m);
  expect(texts.join(" ")).not.toMatch(/\brows?\b/);
  const names = texts.map((t) => t.split("\n")[0]!.trim());
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
});

test("P42 archiving Bars, which sits under Food & drink, starts Move it to on Food & drink", async ({ page, workerEmail }) => {
  await runDecember(workerEmail, "--food-group");
  await open(page, "/accounts/categories");
  await categoryRow(page, "Bars").click();
  await sheet(page).getByRole("button", { name: "Merge or archive" }).click();
  const moveTo = sheet(page).getByLabel(/1 bank category lands here\. Move it to/);
  await expect(moveTo.locator("option:checked")).toHaveText(/Food & drink/);
  await sheet(page).getByRole("button", { name: "Archive Bars" }).click();
  await expect(history(page).first()).toContainText("the bank's Bars now lands in Food & drink");
});

test("P43 sending the bank's Groceries to Restaurants keeps Whole Foods in Groceries, as the bank labeled it, with the change in its history", async ({ page, december }, testInfo) => {
  await open(page, "/accounts/categories");
  await page.getByLabel("Bank's Groceries becomes").selectOption({ label: "Restaurants" });
  await expect(history(page).first()).toContainText("Bank's Groceries: Groceries → Restaurants");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "categories-remap");
  // Whole Foods was here already and you never labeled it: it keeps Groceries, and its own history shows why.
  await open(page, `/activity/${december.rows["whole-foods"]}`);
  await expect(page.getByRole("button", { name: /^Category: Groceries/ })).toBeVisible();
  await expect(history(page).first()).toContainText("Bank's Groceries: Groceries → Restaurants");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "row-after-remap");
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot(page, testInfo, "row-after-remap-dark");
});
