import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, expectOneMoneyFormat, isPhone, putInSplit, screenshot, test } from "./december";

/**
 * Rows you add yourself, clicked end to end on a fresh made-up December at
 * phone and laptop size (section Q of docs/test_cases.md): + Add a cash
 * dinner, split it, link Alex's Venmo to his share, change it, delete it, and
 * Undo each; your spend never moves (option A).
 */

test.describe.configure({ timeout: 150_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const notice = (page: Page) => page.getByTestId("row-notice").getByRole("status");
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();
const share = (page: Page, person: string) => page.locator(`[data-testid="share"][data-person="${person}"]`);
const yourSpend = async (page: Page) => {
  await open(page, "/?p=month&m=2026-12");
  return page.getByTestId("your-spend").innerText();
};

/** + Add on Activity: a $60 cash dinner on Dec 12, in Restaurants. Lands on its own screen. */
async function addDinner(page: Page, testInfo?: Parameters<typeof screenshot>[1]) {
  await open(page, "/activity");
  await page.getByTestId("add-row").click();
  const sheet = page.getByRole("dialog", { name: "Add a payment" });
  await expect(sheet).toContainText("For money your bank won't show, like cash.");
  await expect(sheet.getByRole("radio", { name: "Money out" })).toHaveAttribute("aria-checked", "true");
  await sheet.getByLabel("Amount").fill("60");
  await sheet.getByLabel("Date").fill("2026-12-12");
  await sheet.getByLabel("What it was").fill("Dinner at Lupa");
  await expect(sheet.getByRole("radio", { name: "Cash" })).toHaveAttribute("aria-checked", "true");
  await sheet.getByRole("button", { name: /No category/ }).click();
  await page.getByRole("option", { name: "Restaurants" }).click();
  await expect(sheet.getByTestId("added-row-counts")).toHaveText(
    "Cash came out of your bank earlier (an ATM), so this doesn't add to your spend again. Split it to track who owes you.",
  );
  if (testInfo) await screenshot(page, testInfo, "add-row", { fullPage: false });
  await sheet.getByRole("button", { name: "Add it" }).click();
  await page.waitForURL(/\/activity\/[0-9a-f-]{36}$/);
  await expect(notice(page)).toContainText("Added");
  await expect(page.getByRole("heading", { level: 1, name: "Dinner at Lupa" })).toBeVisible();
  return page.url().split("/activity/")[1] ?? "";
}

test("Q13 + Add a cash dinner: it opens on its own screen, Added with Undo, reads Added by you · Cash, and your spend doesn't move", async ({ page }, testInfo) => {
  const before = await yourSpend(page);
  const id = await addDinner(page, testInfo);
  await expect(page.getByRole("main")).toContainText("Added by you · Cash");
  await expect(page.getByTestId("added-row-note")).toContainText("not in your spend or total paid");
  await expect(page.getByRole("radiogroup", { name: "Type" }).getByRole("radio")).toHaveText(["Spending"]);
  await expectFitsWidth(page);
  await expectOneMoneyFormat(page);
  await screenshot(page, testInfo, "added-row");
  // In the list, with how you paid.
  await open(page, "/activity?q=lupa");
  await expect(page.getByTestId("activity-row")).toHaveCount(1);
  await expect(page.getByTestId("activity-row")).toContainText("Added by you · Cash");
  expect(await yourSpend(page)).toBe(before);
  // Undo from its history takes it away; the screen says so, with Undo to bring it back.
  await open(page, `/activity/${id}`);
  await page.getByTestId("history-entry").filter({ hasText: "Added by you" }).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("main").getByText("Gone", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Dinner at Lupa" })).toBeVisible();
  await page.getByTestId("history-entry").first().getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByRole("button", { name: "Change", exact: true })).toBeVisible();
});

test("Q14 split it 3 ways, link Alex's Venmo to his share: Alex owes nothing, Sam $20.00, your spend unchanged", async ({ page, december }) => {
  const before = await yourSpend(page);
  const id = await addDinner(page);
  await open(page, `/activity/${id}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  for (const name of ["Alex Chen", "Sam Park"]) await putInSplit(page, name);
  await page.getByRole("button", { name: /^Save( split)?$/ }).click();
  await saved(page, "Split saved");
  await open(page, `/activity/${id}`);
  await expect(page.getByTestId("share")).toHaveCount(3);
  // Alex pays his $20 on Venmo: link it from his share.
  await share(page, december.people["alex"] ?? "").getByRole("link", { name: "Link a payment" }).click();
  await page.waitForURL(/\/share\//);
  await page.getByTestId("money-in").filter({ hasText: "Alex Chen" }).first().click();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page, /Linked to Alex Chen's share/);
  await open(page, `/activity/${id}`);
  await expect(page.getByTestId("share").filter({ hasText: "Alex Chen" })).toContainText("Paid back");
  await expect(page.getByTestId("share").filter({ hasText: "Sam Park" })).toContainText("Owes $20.00");
  expect(await yourSpend(page)).toBe(before);
});

test("Q19 + Add a cash dinner for you, Alex and Sam in one go: the faces show $20.00 each, it opens split, owed to you grows and your spend doesn't; one Undo takes both", async ({ page }) => {
  const before = await yourSpend(page);
  await open(page, "/activity");
  await page.getByTestId("add-row").click();
  const sheet = page.getByRole("dialog", { name: "Add a payment" });
  await sheet.getByLabel("Amount").fill("60");
  await sheet.getByLabel("Date").fill("2026-12-12");
  await sheet.getByLabel("What it was").fill("Dinner at Lupa");
  await expect(sheet.getByRole("heading", { name: "Who was this for?" })).toBeVisible();
  await sheet.getByRole("checkbox", { name: "Alex Chen", exact: true }).click();
  await sheet.getByRole("checkbox", { name: "Sam Park", exact: true }).click();
  await expect(sheet.getByTestId("face-amount")).toHaveCount(3);
  for (const who of ["You", "Alex", "Sam"]) await expect(sheet.getByTestId("face-amount").filter({ hasText: who })).toHaveText(`${who}$20.00`);
  // Other: the same line, in words that fit any way you paid.
  await sheet.getByRole("radio", { name: "Other" }).click();
  await expect(sheet.getByTestId("added-row-counts")).toHaveText("This money counted when it left your bank, so this doesn't add to your spend again. Split it to track who owes you.");
  await sheet.getByRole("radio", { name: "Cash" }).click();
  // Money in has no faces: it's linked to what someone owes, not split.
  await sheet.getByRole("radio", { name: "Money in" }).click();
  await expect(sheet.getByRole("heading", { name: "Who was this for?" })).toHaveCount(0);
  await sheet.getByRole("radio", { name: "Money out" }).click();
  await sheet.getByRole("button", { name: "Add it" }).click();
  await page.waitForURL(/\/activity\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("share")).toHaveCount(3);
  await expect(page.getByTestId("share").filter({ hasText: "Sam Park" })).toContainText("Owes $20.00");
  await expect(page.getByTestId("history-entry")).toHaveCount(1);
  expect(await yourSpend(page)).toBe(before);
  await page.goBack();
  await page.waitForLoadState("networkidle");
  await page.getByTestId("history-entry").filter({ hasText: "Added by you" }).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("main").getByText("Gone", { exact: true })).toBeVisible();
});

test("Q15 change it to $66: its next version opens, Saved with Undo, the split is $22.00 each; Undo opens the first again at $20.00", async ({ page }, testInfo) => {
  const id = await addDinner(page);
  await open(page, `/activity/${id}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  for (const name of ["Alex Chen", "Sam Park"]) await putInSplit(page, name);
  await page.getByRole("button", { name: /^Save( split)?$/ }).click();
  await saved(page, "Split saved");
  await open(page, `/activity/${id}`);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Change this payment" });
  await expect(sheet.getByLabel("Amount")).toHaveValue("60.00");
  await sheet.getByLabel("Amount").fill("66");
  await screenshot(page, testInfo, "change-added-row", { fullPage: false });
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL((url) => /\/activity\/[0-9a-f-]{36}$/.test(url.pathname) && !url.pathname.endsWith(id));
  await expect(notice(page)).toContainText("Saved");
  await expect(page.getByTestId("share").filter({ hasText: "Sam Park" })).toContainText("$22.00");
  // Its history keeps every step, from before the edit too.
  await expect(page.getByTestId("history-entry")).toHaveCount(3);
  await expect(page.getByTestId("history-entry").first()).toContainText("Edited");
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await page.waitForURL((url) => url.pathname.endsWith(id));
  await expect(page.getByTestId("share").filter({ hasText: "Sam Park" })).toContainText("$20.00");
});

test("Q16 delete it: asked once, Deleted with Undo, gone from Activity; Undo brings it back. A bank row has neither button", async ({ page, december }, testInfo) => {
  const id = await addDinner(page);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("delete-confirm")).toContainText("Delete Dinner at Lupa? You can undo it.");
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page.getByRole("main").getByText("Deleted", { exact: true })).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "deleted-row", { fullPage: false });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Change", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page.getByRole("main").getByText("Deleted", { exact: true })).toBeVisible();
  await open(page, "/activity?q=lupa");
  await expect(page.getByTestId("activity-row")).toHaveCount(0);
  // The bank's rows stay as it sent them.
  await open(page, `/activity/${december.rows["whole-foods"]}`);
  await expect(page.getByRole("button", { name: "Change", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  expect(id).not.toBe("");
});

test("Q17 money in you add, and where + Add is: Activity always, Home on a laptop only", async ({ page }, testInfo) => {
  await open(page, "/?p=month&m=2026-12");
  await expect(page.getByTestId("add-row")).toBeVisible({ visible: !isPhone(testInfo) });
  await open(page, "/activity");
  await page.getByTestId("add-row").click();
  const sheet = page.getByRole("dialog", { name: "Add a payment" });
  await sheet.getByRole("radio", { name: "Money in" }).click();
  await expect(sheet.getByText("How you got it", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /No category/ })).toHaveCount(0);
  await sheet.getByLabel("Amount").fill("20");
  await sheet.getByLabel("What it was").fill("Sam, cash for tacos");
  await sheet.getByRole("radio", { name: "Other" }).click();
  await sheet.getByRole("button", { name: "Add it" }).click();
  await expect(sheet.getByTestId("sheet-problem")).toHaveText("Say how you got it");
  await sheet.getByLabel("How you got it, in your words").fill("Apple Cash");
  await sheet.getByRole("button", { name: "Add it" }).click();
  await page.waitForURL(/\/activity\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main")).toContainText("Added by you · Apple Cash");
  await expect(page.getByRole("radiogroup", { name: "Type" }).getByRole("radio")).toHaveText(["Income", "Payback"]);
  await expectFitsWidth(page);
});

test("Q18 a Delete that can't be undone (someone on only its split removed since) has no Undo, says something changed since, and Add it again fills in its amount, day and name", async ({ page }) => {
  await open(page, "/people");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill("Riley Kim");
  await page.getByRole("button", { name: "Add Riley Kim" }).click();
  await saved(page, "Added Riley Kim");
  const id = await addDinner(page);
  await open(page, `/activity/${id}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  await putInSplit(page, "Riley Kim");
  await page.getByRole("button", { name: /^Save( split)?$/ }).click();
  await saved(page, "Split saved");
  await open(page, `/activity/${id}`);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page.getByRole("main").getByText("Deleted", { exact: true })).toBeVisible();
  await open(page, "/people");
  await page.getByTestId("person").filter({ hasText: "Riley Kim" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove Riley" }).click();
  await page.waitForURL((url) => url.pathname === "/people");
  await open(page, `/activity/${id}`);
  await expect(page.getByTestId("undo-blocked")).toHaveText("Something it was linked to, or someone on its split, changed since, so it can't come back as it was. Add it again to start over.Add it again");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add it again" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a payment" });
  await expect(sheet.getByLabel("Amount")).toHaveValue("60.00");
  await expect(sheet.getByLabel("What it was")).toHaveValue("Dinner at Lupa");
  await sheet.getByRole("button", { name: "Add it" }).click();
  await page.waitForURL((url) => /\/activity\/[0-9a-f-]{36}$/.test(url.pathname) && !url.pathname.endsWith(id));
  await expect(notice(page)).toContainText("Added");
});
