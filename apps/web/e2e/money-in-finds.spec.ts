import type { Page } from "@playwright/test";

import { addRows } from "./seed-accounts";
import { confirmDrafts, draftsLanded, expect, expectFitsWidth, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * Money in finds the right purchase (X5–X10): nothing picked says why at the button, Leave it unlinked and what
 * they owed before Tab end the card without a guess, a person's own payments come first on their page, and a
 * name you told Tab shows who it is in Activity. Fake December only.
 */
test.describe.configure({ timeout: 150_000 });

const main = (page: Page) => page.getByTestId("main-action");
const whoIs = (page: Page) => page.getByTestId("who-is-this");

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

async function withSean(page: Page, email: string): Promise<DecemberIds> {
  const { stdout } = await runDecember(email, "--new-sender");
  await open(page, "/");
  return JSON.parse(stdout) as DecemberIds;
}

test("X6 nothing picked says so right at the button; Leave it unlinked · Next keeps all of it left", async ({ page, workerEmail }, testInfo) => {
  const ids = await withSean(page, workerEmail);
  const sean = ids.rows["venmo-sean-47"] ?? "";
  await open(page, `/review?row=${sean}`);
  await whoIs(page).getByRole("button", { name: "Add “Sean Diaz” as a new person" }).click();
  await expect(main(page)).toHaveText(/^Save · Next/);
  await main(page).click();
  // Said above the button, where you're looking, with the button still in view; nothing drafted.
  const why = page.getByTestId("main-problem");
  await expect(why).toHaveText("Tap what Sean paid you back for");
  await expect(why).toBeInViewport();
  await expect(main(page)).toBeInViewport();
  await expect(page.getByTestId("open-summary")).toHaveCount(0);
  await screenshot(page, testInfo, "money-in-nothing-picked", { fullPage: false });
  // Not sure yet: leave it, and the next card shows; it waits with all $47.00 left.
  await page.getByTestId("leave-unlinked").click();
  await expect(page.getByTestId("card-slot")).not.toHaveAttribute("data-row-id", sean);
  expect(await confirmDrafts(page)).toContainEqual(expect.stringMatching(/Sean Diaz \+\$47\.00 · Dec 28 → left unlinked · \$47\.00 left/));
  await open(page, `/activity/${sean}`);
  await expect(page.getByRole("main")).toContainText("$47.00 left");
});

test("X7 What Sean owed before Tab: ticked on the card, it takes what's left; saved, Sean is added owing it from before Tab, and this paid it", async ({ page, workerEmail }, testInfo) => {
  const ids = await withSean(page, workerEmail);
  await open(page, `/review?row=${ids.rows["venmo-sean-47"]}`);
  await whoIs(page).getByRole("button", { name: "Add “Sean Diaz” as a new person" }).click();
  const before = page.getByTestId("before-tab").getByTestId("purchase");
  await expect(before).toContainText("What Sean owed before Tab");
  await before.getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for What Sean owed before Tab")).toHaveValue("47.00");
  await expect(page.getByTestId("adds-up")).toHaveText("Adds up to $47.00 ✓");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "money-in-before-tab");
  await main(page).click();
  await draftsLanded(page);
  expect(await confirmDrafts(page)).toContainEqual(expect.stringMatching(/Sean Diaz \+\$47\.00 · Dec 28 → owed before Tab \$47\.00/));
  await open(page, "/people");
  const row = page.getByTestId("person").filter({ hasText: "Sean Diaz" });
  await expect(row).toContainText("settled");
  await row.click();
  await expect(page.getByRole("main")).toContainText("before Tab");
});

test("X9 Paid me back · Link a transaction: Sam's own payments first (his name, or a name he goes by), then every other", async ({ page, december }, testInfo) => {
  const [remembered, own, other] = await addRows(page, [
    { account: "Venmo", amount: 3000, name: 'Sam P "dinner"', date: "2026-12-27" },
    { account: "Venmo", amount: 1500, name: 'Sam Park "cab"', date: "2026-12-29" },
    { account: "Venmo", amount: 1200, name: 'Samantha Reyes "tickets"', date: "2026-12-30" },
  ]);
  // Teach Tab that Sam P is Sam Park.
  await open(page, `/activity/${remembered}/link`);
  await whoIs(page).getByRole("searchbox", { name: "Find who sent it" }).fill("sam");
  await whoIs(page).getByRole("checkbox", { name: "Sam Park", exact: true }).click();
  await page.getByTestId("purchase").filter({ hasText: "Ticketmaster" }).getByRole("checkbox").click();
  await page.getByLabel("Amount for Ticketmaster").fill("10");
  await page.getByText(/^Leave the \$20\.00 on the payment/).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("status").filter({ hasText: /paid you back/ }).waitFor();
  await open(page, `/people/${december.people["sam"]}`);
  await page.getByRole("button", { name: "Paid me back" }).click();
  const dialog = page.getByRole("dialog");
  const theirs = dialog.getByTestId("money-in-theirs");
  await expect(theirs.getByRole("heading")).toHaveText("Sam's payments");
  await expect(theirs).toContainText("Sam Park");
  await expect(theirs).toContainText("Sam P");
  // Part of a name is no match: Samantha's is with every other payment, still there to pick.
  await expect(theirs).not.toContainText("Samantha");
  await expect(dialog.getByTestId("money-in-other")).toContainText("Samantha Reyes");
  await expect(dialog.getByTestId("money-in-other").getByRole("heading")).toHaveText("Other money in");
  await screenshot(page, testInfo, "paid-me-back-theirs-first", { fullPage: false });
  void own;
  void other;
});

test("X10 a name you told Tab shows who it is: Sam P → Sam Park in Activity, and on its screen", async ({ page, december }) => {
  void december;
  const [first] = await addRows(page, [{ account: "Venmo", amount: 3000, name: 'Sam P "dinner"', date: "2026-12-27" }]);
  await open(page, `/activity/${first}/link`);
  await whoIs(page).getByRole("searchbox", { name: "Find who sent it" }).fill("sam");
  await whoIs(page).getByRole("checkbox", { name: "Sam Park", exact: true }).click();
  await page.getByTestId("purchase").filter({ hasText: "Ticketmaster" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("status").filter({ hasText: /paid you back/ }).waitFor();
  await open(page, `/activity?q=${encodeURIComponent("Sam P")}`);
  await expect(page.locator(`[data-row-id="${first}"]`).first()).toContainText("Sam P → Sam Park");
  await open(page, `/activity/${first}`);
  await expect(page.getByTestId("known-as")).toHaveText("Sam P is Sam Park");
});
