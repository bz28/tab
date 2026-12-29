import { expect, expectFitsWidth, isPhone, screenshot, test } from "./fixtures";

/** Opens a screen and waits for React to take over (clicks and screenshots before that are lost or race it). */
async function open(page: import("@playwright/test").Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const rows = (page: import("@playwright/test").Page) => page.getByTestId("activity-row");
const row = (page: import("@playwright/test").Page, id: string) => page.locator(`[data-row-id="${id}"]`);

test("J3 clear To review", async ({ page }, testInfo) => {
  await open(page, "/activity?view=review");
  await expect(page.getByRole("button", { name: /^To review/ })).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(17);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "activity-review");

  // The tie is yours to pick: its ✓ waits until then.
  await expect(row(page, "chase-venmo-32").getByRole("button", { name: /looks right/ })).toBeDisabled();
  const tie = page.getByTestId("tie-card");
  await tie.getByRole("radio", { name: /Alex/ }).click();
  await tie.getByRole("button", { name: "Pair them" }).click();
  await expect(tie).toHaveCount(0);

  if (isPhone(testInfo)) {
    // On a phone: tap ✓ on each row.
    while ((await rows(page).count()) > 0) {
      const before = await rows(page).count();
      await rows(page).first().getByRole("button", { name: /looks right/ }).click();
      await expect(rows(page)).toHaveCount(before - 1);
    }
  } else {
    // On a laptop: J to pick the first row, then Enter clears each in turn.
    await page.keyboard.press("j");
    await expect(rows(page).first()).toHaveAttribute("data-selected", "true");
    while ((await rows(page).count()) > 0) {
      const before = await rows(page).count();
      await page.keyboard.press("Enter");
      await expect(rows(page)).toHaveCount(before - 1);
    }
  }
  await expect(page.getByText("All caught up")).toBeVisible();
  await expect(page.getByRole("button", { name: /^To review/ })).toContainText("0");
});

test("G8 ✓ Looks right can be undone from the list", async ({ page }) => {
  await open(page, "/activity?view=review");
  await row(page, "whole-foods").getByRole("button", { name: /looks right/ }).click();
  await expect(row(page, "whole-foods")).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "whole-foods")).toHaveCount(1);
});

test("J6 pick between two possible transfer matches", async ({ page }, testInfo) => {
  await open(page, "/activity");
  // In the full list, a short card points to the pick.
  await page.getByRole("button", { name: /needs you to pick its match/ }).click();
  const tie = page.getByTestId("tie-card");
  await expect(tie).toContainText("VENMO PAYMENT");
  await expect(tie.getByRole("radio")).toHaveCount(2);
  await expect(tie.getByRole("button", { name: "Pair them" })).toBeDisabled();
  await screenshot(page, testInfo, "transfer-tie", { fullPage: false });

  await tie.getByRole("radio", { name: /Jordan/ }).click();
  await tie.getByRole("button", { name: "Pair them" }).click();
  await expect(page.getByRole("status")).toContainText("Paired with Jordan");

  // The bank row leaves the main list; it's under Transfers, paired.
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(row(page, "chase-venmo-32")).toHaveCount(0);
  await page.getByRole("button", { name: "Transfers" }).click();
  await row(page, "chase-venmo-32").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "VENMO PAYMENT" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Transfer" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("link", { name: /Jordan/ })).toBeVisible();
  await expect(page.getByTestId("history-entry").first()).toContainText("Paired with Jordan");

  // Undo puts the choice back.
  await page.getByTestId("history-entry").first().getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByTestId("tie-card")).toBeVisible();
});

test("G1 a row changed to Transfer shows under Transfers, out of the totals", async ({ page }) => {
  await open(page, "/activity/whole-foods");
  await page.getByRole("radio", { name: "Transfer" }).click();
  await expect(page.getByText("Between my accounts. Not counted in any total.")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Activity" }).click();
  await page.getByRole("button", { name: "Transfers" }).click();
  await expect(row(page, "whole-foods")).toContainText("transfer");
});

test("G13 a change shows who, when, before and after, and Undo restores it", async ({ page }, testInfo) => {
  await open(page, "/activity/whole-foods");
  await expect(page.getByText("The bank says: Groceries")).toBeVisible();
  await page.getByRole("button", { name: "Category: Groceries", exact: true }).click();
  await page.getByRole("option", { name: "Bars" }).click();
  await expect(page.getByRole("button", { name: "Category: Bars", exact: true })).toBeVisible();
  const entry = page.getByTestId("history-entry").first();
  await expect(entry).toContainText("You");
  await expect(entry).toContainText("Category: Groceries → Bars");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "row-detail");
  await entry.getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByRole("button", { name: "Category: Groceries", exact: true })).toBeVisible();
  await expect(page.getByTestId("history-entry").first()).toContainText("Undid: Category");
});

test("G5 archive a category: it stays on old rows and leaves the picker; + New makes one", async ({ page }) => {
  await open(page, "/accounts/categories");
  await page.getByTestId("category-row").filter({ hasText: "Bars" }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/Archived: kept on old rows/)).toBeVisible();

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Activity" }).click();
  await row(page, "nye-bar").getByRole("link").click();
  await page.getByRole("button", { name: /Category: Bars/ }).click();
  await expect(page.getByRole("listbox", { name: "Categories" }).getByRole("option", { name: "Bars" })).toHaveCount(0);
  // Typing an archived name offers it back, not a duplicate.
  await page.getByRole("textbox", { name: "Find or create a category" }).fill("bars");
  await expect(page.getByRole("button", { name: "Bring back “Bars”" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^New/ })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Find or create a category" }).fill("Treats");
  await page.getByRole("button", { name: "New “Treats”" }).click();
  await expect(page.getByRole("button", { name: "Category: Treats", exact: true })).toBeVisible();
});

test("G3 G4 rename, then merge, and every row follows", async ({ page }, testInfo) => {
  await open(page, "/accounts/categories");
  await page.getByTestId("category-row").filter({ hasText: "Restaurants" }).click();
  await page.getByLabel("Name").fill("Eating out");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("category-row").filter({ hasText: "Eating out" })).toBeVisible();

  await page.getByTestId("category-row").filter({ hasText: "Concerts" }).click();
  await page.getByLabel("Merge into").selectOption({ label: "Entertainment" });
  await expect(page.getByText(/1 row moves to Entertainment/)).toBeVisible();
  await page.getByRole("button", { name: "Merge into Entertainment" }).click();
  await expect(page.getByTestId("category-row").filter({ hasText: "Concerts" })).toHaveCount(0);
  await expect(page.getByTestId("history-entry").first()).toContainText("Merged: Concerts → Entertainment");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "categories-merged");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Activity" }).click();
  await expect(row(page, "dinner-tacos")).toContainText("Eating out");
  await row(page, "tickets").getByRole("link").click();
  await expect(page.getByRole("button", { name: "Category: Entertainment", exact: true })).toBeVisible();
  await expect(page.getByTestId("history-entry").first()).toContainText("Merged: Concerts → Entertainment");
});

test("G6 map the bank's Entertainment to your Concerts", async ({ page }) => {
  await open(page, "/accounts/categories");
  const select = page.getByLabel("Bank's Entertainment becomes");
  await select.selectOption({ label: "Concerts" });
  await expect(select).toHaveValue("concerts");
  await expect(page.getByTestId("history-entry").first()).toContainText("Bank's Entertainment: Entertainment → Concerts");
});

test("G10 G11 rows before Tab are grey with a note, and still editable", async ({ page }) => {
  await open(page, "/activity");
  await expect(page.getByTestId("before-tab-note")).toContainText("as the bank labeled them");
  await row(page, "nov-dinner").getByRole("link").click();
  await expect(page.getByTestId("before-tab-note")).toBeVisible();
  await expect(page.getByText("In To review")).toHaveCount(0);
  await page.getByRole("radio", { name: "Transfer" }).click();
  // Edited: it counts as reviewed, no longer "as the bank labeled it".
  await expect(page.getByTestId("before-tab-note")).toHaveCount(0);
});

test("filters and search narrow the list, and Back keeps them", async ({ page }) => {
  await open(page, "/activity");
  await page.getByRole("searchbox", { name: "Search rows" }).fill("whole foods");
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole("button", { name: /Filters/ }).click();
  await page.getByRole("button", { name: "December" }).click();
  await page.getByRole("button", { name: "Show 1 row" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(page).toHaveURL(/from=2026-12-01/);
  await rows(page).first().getByRole("link").click();
  await page.getByRole("main").getByRole("link", { name: "Activity" }).click();
  await expect(rows(page)).toHaveCount(1);

  await open(page, "/activity?person=alex");
  await expect(row(page, "tickets")).toHaveCount(1);
  await expect(row(page, "whole-foods")).toHaveCount(0);
  await open(page, "/activity?view=left");
  await expect(row(page, "venmo-alex-150")).toContainText("$110 left");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 Activity, a row and Categories fit the screen in ${colorScheme} mode`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    for (const [path, name] of [
      ["/activity", "activity"],
      ["/activity/tickets", "row-split"],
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

test("J3 Enter on a button of its own does that button's job, not ✓ on the selected row", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "keys are for the laptop");
  await open(page, "/activity?view=review");
  await page.keyboard.press("j");
  await expect(rows(page).first()).toHaveAttribute("data-selected", "true");
  const count = await rows(page).count();
  await page.getByRole("button", { name: /^Filters/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
  await expect(rows(page)).toHaveCount(count);
});

test("filters applied right after typing keep the search", async ({ page }) => {
  await open(page, "/activity");
  await page.getByRole("searchbox", { name: "Search rows" }).fill("whole foods");
  await page.getByRole("button", { name: /Filters/ }).click();
  await page.getByRole("button", { name: "December" }).click();
  await page.getByRole("button", { name: /^Show/ }).click();
  await expect(page).toHaveURL(/q=whole\+foods/);
  await expect(rows(page)).toHaveCount(1);
});

test("a view picked right after typing stays picked, with the search", async ({ page }) => {
  await open(page, "/activity");
  await page.getByRole("searchbox", { name: "Search rows" }).fill("venmo");
  await page.getByRole("button", { name: "Transfers" }).click();
  // The search's own write to the address lands later; it must not bring the old view back.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/view=transfers/);
  await expect(page).toHaveURL(/q=venmo/);
  await expect(page.getByRole("button", { name: "Transfers" })).toHaveAttribute("aria-pressed", "true");
});

test("G13 undo, then undo the undo: the first change no longer reads as undone", async ({ page }) => {
  await open(page, "/activity/whole-foods");
  await page.getByRole("radio", { name: "Transfer" }).click();
  await page.getByTestId("history-entry").first().getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByTestId("history-entry").nth(1)).toContainText("undone");
  await page.getByTestId("history-entry").first().getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByRole("radio", { name: "Transfer" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("history-entry").nth(2)).toContainText("Type: Spending → Transfer");
  await expect(page.getByTestId("history-entry").nth(2)).not.toContainText("undone");
});

test("a view asked for during a slow page load isn't undone by the search's late write", async ({ page }) => {
  await open(page, "/activity");
  // Hold the Transfers page for a second, as a slow phone network would.
  await page.route(
    (url) => url.pathname === "/activity" && url.searchParams.get("view") === "transfers",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    },
  );
  const search = page.getByRole("searchbox", { name: "Search rows" });
  await search.fill("ven");
  await page.getByRole("button", { name: "Transfers" }).click();
  await search.fill("venm");
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(/view=transfers/);
  await expect(page).toHaveURL(/q=venm/);
});

test("the pick-its-match banner starts To review with an empty search, in the list and the address", async ({ page }) => {
  await open(page, "/activity");
  await page.getByRole("searchbox", { name: "Search rows" }).fill("venmo");
  await page.getByRole("button", { name: /needs you to pick its match/ }).click();
  await expect(page).toHaveURL(/view=review$/);
  await expect(page.getByRole("searchbox", { name: "Search rows" })).toHaveValue("");
  await expect(rows(page)).toHaveCount(17);
});

test("the Activity tab starts fresh: the search box follows the address when it changes from outside", async ({ page }) => {
  await open(page, "/activity");
  const all = await rows(page).count();
  const search = page.getByRole("searchbox", { name: "Search rows" });
  await search.fill("venmo");
  await expect(page).toHaveURL(/q=venmo/);
  const filtered = await rows(page).count();
  expect(filtered).toBeLessThan(all);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Activity" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(search).toHaveValue("");
  await expect(rows(page)).toHaveCount(all);
  // Back brings the search back, box and list together.
  await page.goBack();
  await expect(search).toHaveValue("venmo");
  await expect(rows(page)).toHaveCount(filtered);
});

test("Bring back on a category under an archived parent says what to do", async ({ page }) => {
  await open(page, "/accounts/categories");
  for (const name of ["Restaurants", "Groceries", "Bars", "Food & drink"]) {
    await page.getByTestId("category-row").filter({ hasText: name }).click();
    await page.getByRole("button", { name: "Archive" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const archived = page.getByRole("region", { name: /Archived/ });
  await archived.getByRole("listitem").filter({ hasText: "Bars" }).getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Food & drink is archived. Bring it back first");
  await expect(archived.getByRole("listitem").filter({ hasText: "Bars" })).toBeVisible();
});

test("the Activity tab tapped while still typing drops the search for good", async ({ page }) => {
  await open(page, "/activity");
  const all = await rows(page).count();
  const search = page.getByRole("searchbox", { name: "Search rows" });
  await search.fill("venmo");
  // Straight away, before the search reaches the address.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Activity" }).click();
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/activity$/);
  await expect(search).toHaveValue("");
  await expect(rows(page)).toHaveCount(all);
});
