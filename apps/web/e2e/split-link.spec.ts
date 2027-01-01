import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, putInSplit, runDecember, screenshot, test, type DecemberIds } from "./december";

/**
 * The Split, Link, share and People screens, clicked end to end on a fresh
 * made-up December at phone and laptop size (J4, J5, and the screen parts
 * of B1–B5, C1–C16 and H3). Every amount on these screens comes from the
 * server; these tests check what it shows and what it saved.
 */

// Each test loads a fresh December and makes several saves, each a trip to the server.
test.describe.configure({ timeout: 90_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** A person's line ("You" is yours: other lines say "owes you"). */
const line = (page: Page, name: string) =>
  name === "You" ? page.locator('[data-testid="split-line"][data-person="me"]') : page.getByTestId("split-line").filter({ hasText: name });
/** The sheet's Save: "Save split" on Split, "Save" on Link and a share. */
const bar = (page: Page) => page.getByRole("button", { name: /^Save( split)?$/ });
/**
 * Waits for a save to finish: its notice shows only once the saved sheet is back from the server
 * (a busy dev server can take a while, so this waits on that state, not on a clock).
 */
const saved = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text }).waitFor();


/** Each person's line, as "Name $x.xx". */
async function lines(page: Page) {
  return (await page.getByTestId("split-line").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
}

test("J4 split, remove Jordan, relink his payment", async ({ page, december }, testInfo) => {
  const wholeFoods = december.rows["whole-foods"];
  const gift = december.rows["venmo-jordan-gift"];

  // Split Whole Foods ($86.40) four ways, to the cent.
  await open(page, `/activity/${wholeFoods}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  for (const name of ["Alex Chen", "Sam Park", "Jordan Lee"]) await putInSplit(page, name);
  await expect(line(page, "Jordan Lee")).toContainText("$21.60");
  await expect(line(page, "You")).toContainText("$21.60");
  await bar(page).click();
  await saved(page, "Split saved");

  // Jordan pays his share: link his $25 Venmo from the share.
  await line(page, "Jordan Lee").getByRole("link", { name: "Jordan Lee" }).click();
  await page.waitForURL(/\/share\//);
  await expect(page.getByRole("heading", { level: 1, name: "Jordan Lee's share" })).toBeVisible();
  const payment = page.getByTestId("money-in").first();
  await expect(payment, "his own money in comes first").toContainText("Jordan Lee");
  await payment.click();
  await expect(page.getByText(/Links \$21\.60 · settled/)).toBeVisible();
  await bar(page).click();
  await saved(page, "Linked to Jordan Lee's share");
  await expect(page.getByTestId("settled")).toContainText("$21.60");

  // Remove Jordan: his $21.60 spreads across everyone left, and his payment will come loose.
  await open(page, `/activity/${wholeFoods}/split`);
  await line(page, "Jordan Lee").getByRole("button", { name: "Remove Jordan Lee" }).click();
  await expect(line(page, "Jordan Lee")).toHaveCount(0);
  await expect(line(page, "You")).toContainText("$28.80");
  await expect(page.getByText(/When you save: Jordan Lee's \$21\.60 payback is no longer linked/)).toBeVisible();
  await screenshot(page, testInfo, "split-remove");
  await bar(page).click();
  await saved(page, "Removed Jordan Lee");
  const flag = page.getByTestId("loose");
  await expect(flag).toContainText("Jordan Lee's $21.60 payback is no longer linked");
  await expect(line(page, "Alex Chen")).toContainText("$28.80");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "split-loose");

  // Relink it: to what Jordan still owes (his half of Lilia), from the Link sheet's list of purchases.
  await flag.getByRole("link", { name: "Relink it" }).click();
  await page.waitForURL(new RegExp(`/activity/${gift}/link`));
  await expect(page.getByRole("heading", { level: 1, name: /^What was Jordan's \$[\d.]+ for\?$/ })).toBeVisible();
  const lilia = page.getByTestId("purchase").filter({ hasText: "Jordan owes $20.00" });
  await lilia.getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Lilia")).toHaveValue("20.00");
  await expect(page.getByTestId("rest-left")).toHaveText("$5.00 left on the payment");
  await bar(page).click();
  await saved(page, "Jordan paid you back $20.00 for Lilia · $5.00 left on the payment");
  await expect(page.getByTestId("loose"), "relinking clears the flag").toHaveCount(0);
  await expect(page.getByTestId("linked")).toContainText("$20.00");

  await open(page, "/people");
  await expect(page.getByTestId("person").filter({ hasText: "Jordan Lee" })).toContainText("settled");
});

test("J5 link $150 from Alex to two purchases, then change one amount by hand", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["venmo-alex-150"]}/link`);
  // C10: what he owes on a purchase is what it's filled with; otherwise your part of it, up to what's left.
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Los Tacos No. 1")).toHaveValue("40.00");
  await page.getByTestId("purchase").filter({ hasText: "Whole Foods" }).first().getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Whole Foods")).toHaveValue("86.40");
  await expect(page.getByTestId("rest-left")).toHaveText("$23.60 left on the payment");
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "link-person");
  await page.getByLabel("Amount for Whole Foods").fill("30");
  await expect(page.getByTestId("rest-left")).toHaveText("$80.00 left on the payment");
  await screenshot(page, testInfo, "link-pick");
  await bar(page).click();
  await saved(page, "Alex paid you back $70.00 for 2 purchases · $80.00 left on the payment");
  await expect(page.getByTestId("linked")).toHaveText([/Los Tacos No\. 1.*\$40\.00/, /Whole Foods.*\$30\.00/]);

  // H3: Alex's card adds up, all time.
  await open(page, "/people");
  // His starting balance is still open: a purchase list pays purchases; his shares card or page pays the rest.
  await expect(page.getByTestId("person").filter({ hasText: "Alex Chen" })).toContainText("$40.00");
  await screenshot(page, testInfo, "people-owed");
  await page.getByTestId("person").filter({ hasText: "Alex Chen" }).click();
  await page.waitForURL(/\/people\/[^/]+$/);
  // The tiles say each part (the sum line under the big number is gone): $180.00 paid for him, $140.00 back, $40.00 today.
  await expect(page.getByTestId("card-paid-for")).toContainText("$180.00");
  await expect(page.getByTestId("card-paid-back")).toContainText("$140.00");
  await expect(page.getByTestId("card-owes-you")).toContainText("$40.00");
  await expect(page.getByTestId("person-item").first()).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "person");
});

test("B1 B4 add a 4th person to an even split, then remove him: shares to the cent", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await page.getByRole("radio", { name: "Even" }).click();
  await putInSplit(page, "Jordan Lee");
  await expect(line(page, "Jordan Lee")).toContainText("$50.00");
  await bar(page).click();
  await saved(page, "Split saved");
  await line(page, "Jordan Lee").getByRole("button", { name: "Remove Jordan Lee" }).click();
  await expect.poll(() => lines(page)).toEqual([
    expect.stringContaining("$66.67"),
    expect.stringContaining("$66.67"),
    expect.stringContaining("$66.66"),
  ]);
});

test("B6 nothing is called wrong before you try to save, and Save says what's missing", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await expect(page.getByRole("radio", { name: "Custom" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("checkbox", { name: "Jordan Lee", exact: true }).click();
  await expect(line(page, "Jordan Lee")).toBeVisible();
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(bar(page)).toBeEnabled();
  await bar(page).click();
  await expect(page.getByTestId("split-problem")).toHaveText("Type an amount for Jordan Lee");
  // Even fills everyone in: the problem goes, and the odd cent is said out loud.
  await page.getByRole("radio", { name: "Even" }).click();
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(page.getByTestId("odd-cent")).toHaveCount(0); // $200.00 in four is $50.00 each
  await page.getByRole("button", { name: "Remove Jordan Lee" }).click();
  await expect(page.getByTestId("odd-cent")).toHaveText("$200.00 doesn't split into three evenly, so Sam's share is a cent less.");
});

test("B6 U10 Save on a split you haven't changed saves nothing, even before the preview is back", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await expect(page.getByTestId("split-state")).toHaveCount(0);
  await bar(page).click();
  await expect(page.getByTestId("split-state")).toHaveText("Nothing changed to save");
  await expect(page.getByRole("status").filter({ hasText: "Split saved" })).toHaveCount(0);
});

test("B6 Save on a To review row's unchanged split saves it, so it counts as reviewed", async ({ page, december }) => {
  // A charge waiting for review (money in has nothing to split): its own screen says so.
  const rowId = december.rows["lilia-posted"] ?? "";
  await open(page, `/activity/${rowId}`);
  await expect(page.getByRole("link", { name: "Review it" })).toBeVisible();
  await open(page, `/activity/${rowId}/split`);
  await expect(page.getByTestId("split-state")).toHaveCount(0);
  await bar(page).click();
  await saved(page, "Split saved");
  await open(page, `/activity/${rowId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Lilia" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Review it" })).toHaveCount(0);
});

test("B6 a Save tapped before the preview is back holds the sheet still, then saves just that", async ({ page, december }) => {
  const rowId = december.rows["lilia-posted"] ?? "";
  // Slow every server action (the preview and the save) so the tap lands while the preview is still out.
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto(`/activity/${rowId}/split`);
  await expect(page.getByRole("heading", { level: 1, name: "Split" })).toBeVisible();
  await bar(page).click();
  await expect(page.getByText("Checking…")).toBeVisible();
  // Nothing can change under the tapped Save.
  // Checked at once, while the preview is still out (a retrying check would pass later, once the save itself is busy).
  expect(await page.getByRole("checkbox", { name: "Alex Chen", exact: true }).isDisabled()).toBe(true);
  await saved(page, "Split saved");
  await expect(line(page, "Alex Chen")).toHaveCount(0);
});

test("B2 P2 U10 custom you $100, Alex $60, Sam $40; remove Sam: you $120, Alex $80", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await expect(page.getByRole("radio", { name: "Custom" })).toHaveAttribute("aria-checked", "true");
  // You take whatever the others leave: it always adds up, nothing to work out.
  await page.getByLabel("Alex Chen's share").fill("60");
  await page.getByLabel("Sam Park's share").fill("40");
  await expect(page.getByLabel("Your share")).toHaveValue("100.00");
  await expect(line(page, "You")).toContainText("the rest");
  // Changed, not saved yet: said where Save split is, the same words To review uses.
  await expect(page.getByTestId("split-state")).toHaveText("Not saved yet");
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(page.getByTestId("split-help")).toHaveCount(0);
  await bar(page).click();
  await saved(page, "Split saved");
  await expect(page.getByTestId("split-state")).toHaveCount(0);
  // Alex's $70 Venmo paid more than his $60 share: it came loose, flagged with a way to relink it.
  await expect(page.getByTestId("loose")).toContainText("Alex Chen's $70.00 payback is no longer linked");
  // P1: Sam's $40.00 spreads evenly over everyone left, $20.00 each.
  await line(page, "Sam Park").getByRole("button", { name: "Remove Sam Park" }).click();
  await expect(line(page, "You")).toContainText("$120.00");
  await expect(line(page, "Alex Chen")).toContainText("$80.00");
  // P41: said before you save, read off the split the save itself leaves.
  await expect(page.getByTestId("split-spread")).toHaveText("Sam Park's $40.00 spreads to Alex Chen and you, $20.00 each.");
  await bar(page).click();
  await saved(page, "Removed Sam Park");
});

test("P2 P40 typing your own share stops you taking the rest: what's left to place is said, Save calls it out, Put it on me takes it", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await page.getByLabel("Your share").fill("100");
  await page.getByLabel("Alex Chen's share").fill("60");
  await page.getByLabel("Sam Park's share").fill("10");
  // Quiet help while you type (not an error before you try); Save (never greyed out) then calls it out and saves nothing.
  await expect(page.getByTestId("split-balance")).toContainText("$30.00 left to place");
  await expect(page.getByTestId("split-problem")).toHaveCount(0);
  await expect(page.getByTestId("split-help")).toHaveCount(0);
  await expect(bar(page)).toBeEnabled();
  await bar(page).click();
  await expect(page.getByTestId("split-problem")).toHaveText("$30.00 left to place");
  await expect(page.getByRole("status").filter({ hasText: "Split saved" })).toHaveCount(0);
  // P40: one tap puts what's left on you, and you're the rest again.
  await page.getByRole("button", { name: "Put it on me" }).click();
  await expect(page.getByLabel("Your share")).toHaveValue("130.00");
  await expect(line(page, "You")).toContainText("the rest");
  await expect(page.getByTestId("split-balance")).toHaveText("Adds up to$200.00 ✓");
  await bar(page).click();
  await saved(page, "Split saved");
  await expect(page.getByLabel("Your share")).toHaveValue("130.00");
});

test("P2 others typed past what it cost: how far over, before you save", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/split`);
  await page.getByLabel("Alex Chen's share").fill("150");
  await expect(page.getByLabel("Your share")).toHaveValue("0.00");
  await expect(page.getByTestId("split-balance")).toHaveText("$20.00 over: the shares add up to more than it cost");
  await expect(page.getByRole("button", { name: "Put it on me" })).toHaveCount(0);
  await bar(page).click();
  await expect(page.getByTestId("split-problem")).toHaveText("$20.00 over: the shares add up to more than it cost");
});

test("P3 Even → Custom starts from the even amounts on screen, to the cent, and Sam's line is in it", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["dinner-tacos"]}/split`);
  await putInSplit(page, "Sam Park");
  await expect(line(page, "Sam Park")).toContainText("$26.66");
  await page.getByRole("radio", { name: "Custom" }).click();
  await expect(page.getByLabel("Your share")).toHaveValue("26.67");
  await expect(page.getByLabel("Alex Chen's share")).toHaveValue("26.67");
  await expect(page.getByLabel("Sam Park's share")).toHaveValue("26.66");
  await expect(line(page, "Sam Park")).not.toContainText("not in it yet");
  // Change Alex's: you take the difference.
  await page.getByLabel("Alex Chen's share").fill("20");
  await expect(page.getByLabel("Your share")).toHaveValue("33.34");
  // P1 in the draft: taking Sam out spreads his $26.66 evenly, $13.33 to Alex and $13.33 to you.
  await line(page, "Sam Park").getByRole("button", { name: "Remove Sam Park" }).click();
  await expect(page.getByLabel("Alex Chen's share")).toHaveValue("33.33");
  await expect(page.getByLabel("Your share")).toHaveValue("46.67");
  // P41: who it went to, before you save; gone once you edit again.
  await expect(page.getByTestId("split-spread")).toHaveText("Sam Park's $26.66 spreads to Alex Chen and you, $13.33 each.");
  await bar(page).click();
  await saved(page, "Split saved");
  await expect(page.getByLabel("Your share")).toHaveValue("46.67");
});

test("P41 while editing an even split: taking someone out says where their share goes, read off the save's preview", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["dinner-tacos"]}/split`);
  await putInSplit(page, "Sam Park");
  await expect(line(page, "Sam Park")).toContainText("$26.66");
  await line(page, "Alex Chen").getByRole("button", { name: "Remove Alex Chen" }).click();
  await expect(line(page, "Sam Park")).toContainText("$40.00");
  await expect(page.getByTestId("split-spread")).toHaveText("Alex Chen's $26.67 spreads to Sam Park ($13.34) and you ($13.33).");
  await bar(page).click();
  await saved(page, "Split saved");
  await expect(page.getByTestId("split-spread")).toHaveCount(0);
});

test("B5 remove everyone but you: it becomes just me", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["dinner-tacos"]}/split`);
  await line(page, "Alex Chen").getByRole("button", { name: "Remove Alex Chen" }).click();
  await expect(line(page, "You")).toContainText("$80.00");
  await bar(page).click();
  await saved(page, "Removed Alex Chen");
  await expect(page.getByRole("radio", { name: "Just me" })).toHaveAttribute("aria-checked", "true");
});

test("C6 picking more than came in: Save waits, \"$X over\"", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-40"]}/link`);
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await page.getByTestId("purchase").filter({ hasText: "Ticketmaster" }).getByRole("checkbox").click();
  await page.getByLabel("Amount for Ticketmaster").fill("10");
  await expect(page.getByTestId("link-problem")).toContainText("$10.00 over");
  // Save never greys out: pressed now, it saves nothing and says why.
  await bar(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "$10.00 over" })).toBeVisible();
  await expect(page.getByTestId("linked")).toHaveCount(0);
});

test("C15 one payment for two people: Sam's share from its own sheet, the rest to Alex's purchase, filled from what's left", async ({ page, december }) => {
  // C8: a link clears the share it's attached to, whoever sent the money: Alex's $100 pays Sam's tickets share.
  await open(page, `/activity/${december.rows["tickets"]}/share/${december.people["sam"]}`);
  await page.getByTestId("money-in").filter({ hasText: "$100.00" }).click();
  await bar(page).click();
  await saved(page, /Linked to Sam Park's share/);
  await open(page, `/activity/${december.rows["venmo-alex-100"]}/link`);
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await expect(page.getByLabel("Amount for Los Tacos No. 1")).toHaveValue("30.00");
  await expect(page.getByTestId("link-left")).toHaveText("Alex paid you back $30.00 for Los Tacos No. 1");
});

test("C12 C13 a share paid in cash, another on me (now your spend)", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["tickets"]}/share/${december.people["sam"]}`);
  await page.getByRole("radio", { name: /Paid in cash/ }).click();
  await bar(page).click();
  await saved(page, "Marked paid in cash");
  await expect(page.getByTestId("settled")).toContainText("Paid in cash");

  await open(page, `/activity/${december.rows["dinner-tacos"]}/share/${december.people["alex"]}`);
  await page.getByRole("radio", { name: /On me/ }).click();
  await expect(page.getByText("$40.00 becomes your spend")).toBeVisible();
  await bar(page).click();
  await saved(page, "Alex Chen's share is on you");
  await expect(page.getByTestId("settled")).toContainText("now your spend");
  // C9: taking it off puts it back.
  await page.getByTestId("settled").getByRole("button", { name: "Remove" }).click();
  await saved(page, "No longer on you");
  await expect(page.getByText("Still owes", { exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: /On me/ })).toBeVisible();
});

test("C14 C16 AA2 Keep it: what's left counts as income, in one tap, whether none or part of it is linked", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["deposit"]}/link`);
  await page.getByTestId("keep-it").getByRole("button", { name: "Keep it" }).click();
  await saved(page, "Kept $500.00 as income");

  await open(page, `/activity/${december.rows["venmo-alex-160"]}/link`);
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await bar(page).click();
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1 · $120.00 left on the payment");
  await expect(page.getByTestId("keep-it")).toContainText("Keep it: count the $120.00 as income");
  await page.getByTestId("keep-it").getByRole("button", { name: "Keep it" }).click();
  await saved(page, "Kept $120.00 as income");
  await expect(page.getByTestId("keep-it")).toHaveCount(0);
});

test("R11 the Link sheet's Save right after a tick, in the same moment, saves with that tick: never a stale answer", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["venmo-alex-160"]}/link`);
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  // Count the rest as income and press Save in one go, nothing in between (as fast as any keyboard).
  await page.evaluate(() => {
    [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((r) => r.textContent?.trim() === "Count it as income")?.click();
    [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save")?.click();
  });
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1 · $120.00 left counts as income");
});

test("a refund and a transfer say why there's nothing to link or split", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["carbone-refund"]}/link`);
  await expect(page.getByText(/This is a refund: it lowers its charge/)).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await open(page, `/activity/${december.rows["card-payment-out"]}/split`);
  await expect(page.getByTestId("split-transfer")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("G11 a row from before Tab, split from its own screen: counts as reviewed, and the row shows the split", async ({ page, december }) => {
  await open(page, `/activity/${december.rows["nov-dinner"]}`);
  await expect(page.getByRole("heading", { level: 1, name: "Via Carota" })).toBeVisible();
  await expect(page.getByTestId("before-tab-note")).toBeVisible();
  await page.getByRole("link", { name: "Split" }).click();
  await page.waitForURL(/\/split/);
  await expect(page.getByRole("heading", { level: 1, name: "Split" })).toBeVisible();
  await page.getByRole("radio", { name: "Even" }).click();
  await putInSplit(page, "Alex Chen");
  await expect(line(page, "Alex Chen")).toContainText("$60.00");
  await bar(page).click();
  await saved(page, "Split saved");

  // Back on the row: edited, so no longer "as the bank labeled it", and its shares are the split.
  await page.getByRole("main").getByRole("link", { name: "Back" }).click();
  await page.waitForURL(/\/activity\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Via Carota" })).toBeVisible();
  await expect(page.getByTestId("before-tab-note")).toHaveCount(0);
  await expect(page.locator("#shares")).toContainText("Alex Chen");
  await expect(page.locator("#shares")).toContainText("$60.00");
  // Each share opens its own sheet.
  await page.locator("#shares").getByRole("link", { name: "Alex Chen" }).click();
  await page.waitForURL(/\/share\//);
  await expect(page.getByRole("heading", { level: 1, name: "Alex Chen's share" })).toBeVisible();
});

test("AA1 money in with money left stays in To review: its row's Link opens its card; the Link sheet saves and comes back to the row linked", async ({ page, workerEmail }) => {
  const december = JSON.parse((await runDecember(workerEmail, "--reviewed", "venmo-alex-150")).stdout) as DecemberIds;
  await open(page, `/activity/${december.rows["venmo-alex-150"]}`);
  await page.getByRole("main").getByRole("link", { name: "Link", exact: true }).click();
  await page.waitForURL(/\/review\?row=/);
  await open(page, `/activity/${december.rows["venmo-alex-150"]}`);
  await page.goto(`/activity/${december.rows["venmo-alex-150"]}/link`);
  await expect(page.getByRole("heading", { level: 1, name: "What was Alex's $150.00 for?" })).toBeVisible();
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await bar(page).click();
  await saved(page, "Alex paid you back $40.00 for Los Tacos No. 1");
  await page.getByRole("main").getByRole("link", { name: "Back" }).click();
  await page.waitForURL(/\/activity\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Alex Chen" })).toBeVisible();
  // The row's own screen, read through the app's store, shows the new links.
  await expect(page.getByRole("link", { name: "Los Tacos No. 1" })).toBeVisible();
});

async function paidBackFromPage(page: Page, personId: string, payment: RegExp) {
  // A person's page: Paid me back · Link a transaction links the payment to their oldest open shares.
  await open(page, `/people/${personId}`);
  await page.getByRole("button", { name: "Paid me back" }).click();
  await page.getByRole("dialog").getByRole("button", { name: payment }).click();
  await saved(page, /^Linked /);
}

test("C17 settling up says so: all square, $0.00, and what the payment covered; the count plays once", async ({ page, december }, testInfo) => {
  await paidBackFromPage(page, december.people["alex"] ?? "", /Alex Chen.*\$150\.00/);

  const square = page.getByTestId("all-square");
  await expect(square.getByRole("heading", { name: "All square with Alex" })).toBeVisible();
  // It counts down to $0.00 (under a second), from what this payment covered.
  await expect(square.locator('[data-slot="money"]')).toHaveText("$0.00");
  await expect(square.getByLabel("$80.00 owed, now $0.00")).toBeVisible();
  await expect(page.getByText("The $150.00 from Alex Chen on Venmo covered:")).toBeVisible();
  await expect(page.getByTestId("covered").getByRole("listitem")).toHaveText([/What Alex owed before Tab\s*\$40\.00/, /Los Tacos No\. 1\s*\$40\.00/]);
  await expect(page.getByTestId("card-owes-you")).toContainText("$0.00");
  await expect(page.getByTestId("venmo-request")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "person-all-square");

  // Seen once: the next visit shows $0.00 straight away, with no animation.
  await page.reload();
  await expect(square.locator('[data-slot="money"]')).toHaveText("$0.00");
  await expect(square.locator(".animate-square-in")).toHaveCount(0);
  await page.getByRole("link", { name: "Undo or see history" }).click();
  await page.waitForURL(`/activity/${december.rows["venmo-alex-150"]}`);
});

test("C17 a balance closed by cash shows the plain card, not All square for an earlier payment", async ({ page, december }) => {
  // Alex's $40.00 Venmo pays his starting balance; his Los Tacos share is then paid in cash.
  await paidBackFromPage(page, december.people["alex"] ?? "", /Alex Chen.*\$40\.00/);
  await open(page, `/activity/${december.rows["dinner-tacos"]}/share/${december.people["alex"]}`);
  await page.getByRole("radio", { name: /Paid in cash/ }).click();
  await bar(page).click();
  await saved(page, "Marked paid in cash");

  await open(page, `/people/${december.people["alex"]}`);
  await expect(page.getByTestId("card-owes-you")).toContainText("$0.00");
  await expect(page.getByTestId("all-square")).toHaveCount(0);
  await expect(page.getByText("Alex is settled up")).toBeVisible();
});
