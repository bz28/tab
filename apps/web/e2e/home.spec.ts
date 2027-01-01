import type { Locator, Page } from "@playwright/test";

import { expect, expectFitsWidth, runDecember, screenshot, test, openPaidBack } from "./december";

const DECEMBER = "/?p=month&from=2026-12-01";

/** Opens a screen and waits for React to take over (clicks before that are lost). */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** "$2,340", "−$12.50" → integer cents, so Home's whole dollars and Activity's cents compare exactly. */
async function cents(locator: Locator): Promise<number> {
  return parseCents((await locator.innerText()).trim());
}

function parseCents(text: string): number {
  const match = /^([−-])?\$([\d,]+)(?:\.(\d{2}))?$/.exec(text);
  if (!match) throw new Error(`not an amount: ${text}`);
  const value = Number(match[2]!.replace(/,/g, "")) * 100 + Number(match[3] ?? 0);
  return match[1] ? -value : value;
}

const yourSpend = (page: Page) => page.getByTestId("your-spend");
const listYourSpend = (page: Page) => page.getByTestId("list-your-spend");
const activityRows = (page: Page) => page.getByTestId("activity-row");

/** Taps a link on Home, lands on Activity, and returns to Home. */
async function tapThrough(page: Page, link: Locator, home: string) {
  await link.click();
  await page.waitForURL((url) => url.pathname.startsWith("/activity"));
  await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
  const url = new URL(page.url());
  return {
    url,
    back: async () => {
      await open(page, home);
    },
  };
}

test("J7 every number on Home matches what's behind it when tapped", async ({ page }) => {
  // It taps through to a dozen lists and back.
  test.setTimeout(90_000);
  await open(page, DECEMBER);
  await expect(page.getByTestId("period")).toHaveText("December 2026");
  const spend = await cents(yourSpend(page));
  const totalPaid = await cents(page.getByTestId("total-paid"));
  const paidForOthers = await cents(page.getByTestId("paid-for-others"));
  expect(spend).toBeGreaterThan(0);
  expect(paidForOthers).toBeGreaterThan(0);
  expect(spend + paidForOthers, "total paid = your spend + paid for others").toBe(totalPaid);

  // Your spend and total paid: Activity for December adds its rows up to the same.
  let to = await tapThrough(page, yourSpend(page), DECEMBER);
  expect(Object.fromEntries(to.url.searchParams)).toEqual({ from: "2026-12-01", to: "2026-12-31", counts: "yourSpend" });
  expect(await cents(page.getByTestId("counted-amount"))).toBe(spend);
  await to.back();
  // Total paid opens the rows it adds up (P37 checks each number's list row by row).
  to = await tapThrough(page, page.getByTestId("total-paid"), DECEMBER);
  expect(await cents(page.getByTestId("counted-amount"))).toBe(totalPaid);
  await to.back();

  // Each category, No category and Other: Activity lists the rows that add up to it, for December, with the same your spend.
  const categories = page.getByTestId("category");
  const count = await categories.count();
  expect(count).toBeGreaterThanOrEqual(3);
  let added = 0;
  for (let i = 0; i < count; i++) {
    const item = categories.nth(i);
    const name = (await item.getAttribute("data-category")) ?? "";
    const amount = await cents(item.locator('[data-slot="money"]'));
    added += amount;
    to = await tapThrough(page, item.getByRole("link"), DECEMBER);
    expect(to.url.searchParams.get("counts"), name).toBe("yourSpend");
    expect(to.url.searchParams.get("category") ?? to.url.searchParams.get("groups"), name).toBeTruthy();
    expect(to.url.searchParams.get("from")).toBe("2026-12-01");
    expect(to.url.searchParams.get("to")).toBe("2026-12-31");
    expect(await cents(page.getByTestId("counted-amount")), name).toBe(amount);
    await to.back();
  }
  expect(added, "the categories add up to your spend").toBe(spend);

  // To review: the bar's count is how many cards the queue holds.
  const toReview = Number(await page.getByTestId("to-review").innerText());
  await page.getByTestId("review-bar").getByRole("link", { name: "Start" }).click();
  await page.waitForURL((url) => url.pathname === "/review");
  await expect(page.getByTestId("review-progress")).toHaveAttribute("data-left", String(toReview));
  await open(page, DECEMBER);

  // "$X left": the amount is the "$X left" list's badges added up, on as many payments as the list has.
  const left = page.getByTestId("money-left");
  await expect(left, "the made-up December has money left to link").toBeVisible();
  const leftCents = await cents(left.locator('[data-slot="money"]'));
  await expect(page.getByTestId("money-left-payments"), "a count with its unit").toHaveText(/^\s*· \d+ payments?$/);
  const n = Number((await page.getByTestId("money-left-payments").innerText()).replace(/\D/g, ""));
  to = await tapThrough(page, left, DECEMBER);
  expect(to.url.searchParams.get("view")).toBe("left");
  await expect(activityRows(page)).toHaveCount(n);
  let badges = 0;
  for (const row of await activityRows(page).all()) {
    badges += parseCents((await row.locator('[data-slot="row-badge"]', { hasText: / left$/ }).innerText()).replace(/ left$/, ""));
  }
  expect(badges, "Home's amount is the list's $X left added up").toBe(leftCents);
  await to.back();

  // Recent rows open their own screen; See all opens December's rows.
  const first = page.getByRole("list", { name: "Recent rows" }).getByTestId("activity-row").first();
  const rowId = await first.getAttribute("data-row-id");
  await first.getByRole("link").click();
  await page.waitForURL((url) => url.pathname === `/activity/${rowId}`);
  await open(page, DECEMBER);
  to = await tapThrough(page, page.getByRole("link", { name: "See all" }), DECEMBER);
  expect(await cents(listYourSpend(page))).toBe(spend);

  // Owed to you opens People: its total is the same, and each person's card adds up from their history.
  await open(page, DECEMBER);
  const owed = await cents(page.getByTestId("owed-to-you"));
  await page.getByTestId("owed-to-you").click();
  await page.waitForURL((url) => url.pathname === "/people");
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  expect(await cents(page.getByTestId("people-total")), "People's total is Home's owed to you").toBe(owed);
  const people = page.getByTestId("person");
  expect(await people.count()).toBeGreaterThan(0);
  let byPerson = 0;
  for (let i = 0; i < (await people.count()); i++) {
    const person = people.nth(i);
    const listed = (await person.locator('[data-slot="money"]').count()) ? await cents(person.locator('[data-slot="money"]')) : 0;
    byPerson += listed;
    await person.click();
    await expect(page.getByTestId("person-card")).toBeVisible();
    const card = async (id: string) => cents(page.getByTestId(id).locator('[data-slot="money"]'));
    const [paidFor, paidBack, onMe, owesYou] = [await card("card-paid-for"), await card("card-paid-back"), await card("card-on-me"), await card("card-owes-you")];
    expect(owesYou, "the card's owes you is its People line").toBe(listed);
    expect(paidFor - paidBack, "paid for − paid back = owes you").toBe(owesYou);
    // Their history adds up to the card: shares and starting balances, less on me, are paid for them; links and cash are paid back.
    await openPaidBack(page);
    const sum = async (kinds: string[]) => {
      let total = 0;
      for (const kind of kinds) for (const item of await page.locator(`[data-testid="person-item"][data-kind="${kind}"]`).all()) total += await cents(item.locator('[data-slot="money"]').first());
      return total;
    };
    expect((await sum(["share", "startingBalance"])) - (await sum(["onMe"])), "paid for, from the history").toBe(paidFor);
    expect(await sum(["link", "cash"]), "paid back, from the history").toBe(paidBack);
    expect(await sum(["onMe"]), "on me, from the history").toBe(onMe);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  }
  expect(byPerson, "everyone's balance adds up to the total").toBe(owed);
});

test("H2 owed to you shows today's balance whatever the period", async ({ page }) => {
  await open(page, DECEMBER);
  const today = await cents(page.getByTestId("owed-to-you"));
  expect(today).toBeGreaterThan(0);
  // December's paid for others is a different number: owed to you is all time, less what's been paid back.
  expect(await cents(page.getByTestId("paid-for-others"))).not.toBe(today);
  for (const period of ["/?p=month&from=2026-11-01", "/?p=month&from=2027-01-01", "/?p=quarter&from=2026-10-01", "/?p=year&from=2026-01-01", "/?p=custom&from=2026-12-10&to=2026-12-12"]) {
    await open(page, period);
    expect(await cents(page.getByTestId("owed-to-you")), period).toBe(today);
  }
});

test("H4 an 11:30pm Dec 31 charge posted Jan 2 counts in December", async ({ page, december }) => {
  await open(page, "/?p=month&from=2027-01-01");
  await expect(page.getByTestId("period")).toHaveText("January 2027");
  expect(await cents(yourSpend(page))).toBe(0);
  await open(page, DECEMBER);
  await expect(page.getByRole("list", { name: "Recent rows" }).locator(`[data-row-id="${december.rows["nye-bar"]}"]`)).toBeVisible();
});

test("H5 a custom date range equals its months added up", async ({ page }) => {
  const read = async (path: string) => {
    await open(page, path);
    return {
      yourSpend: await cents(yourSpend(page)),
      totalPaid: await cents(page.getByTestId("total-paid")),
      paidForOthers: await cents(page.getByTestId("paid-for-others")),
    };
  };
  const nov = await read("/?p=month&from=2026-11-01");
  const dec = await read(DECEMBER);
  const both = await read("/?p=custom&from=2026-11-01&to=2026-12-31");
  expect(both).toEqual({
    yourSpend: nov.yourSpend + dec.yourSpend,
    totalPaid: nov.totalPaid + dec.totalPaid,
    paidForOthers: nov.paidForOthers + dec.paidForOthers,
  });
  await expect(page.getByTestId("period")).toHaveText("Nov 1 – Dec 31, 2026");
});

test("H1 total paid leaves out transfers between your accounts and counts pending, marked", async ({ page }) => {
  await open(page, DECEMBER);
  // The $1,500 card payment and the $200 Venmo transfer are paired, so they're nowhere in December's total paid.
  const totalPaid = await cents(page.getByTestId("total-paid"));
  expect(totalPaid).toBeLessThan(150000);
  // Lilia is still pending: counted in your spend, and said so.
  await expect(page.getByTestId("pending")).toContainText("pending");
});

test("Home moves through periods with the arrows and the picker", async ({ page }) => {
  await open(page, DECEMBER);
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page.getByTestId("period")).toHaveText("November 2026");
  await page.getByRole("link", { name: "Next month" }).click();
  await expect(page.getByTestId("period")).toHaveText("December 2026");
  const picker = page.getByRole("navigation", { name: "Period" });
  await picker.getByRole("link", { name: "Quarter" }).click();
  await expect(page.getByTestId("period")).toHaveText("Oct – Dec 2026");
  await expect(picker.getByRole("link", { name: "Quarter" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Next quarter" }).click();
  await expect(page.getByTestId("period")).toHaveText("Jan – Mar 2027");
  await picker.getByRole("link", { name: "Year" }).click();
  await expect(page.getByTestId("period")).toHaveText("2027");
  await page.getByRole("link", { name: "Previous year" }).click();
  await expect(page.getByTestId("period")).toHaveText("2026");

  // Custom: pick the days, then the arrows move by the same number of days.
  await picker.getByRole("link", { name: "Custom" }).click();
  await page.getByLabel("From", { exact: true }).fill("2026-12-10");
  await page.getByLabel("To", { exact: true }).fill("2026-12-16");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByTestId("period")).toHaveText("Dec 10 – Dec 16, 2026");
  await page.getByRole("link", { name: "Next range" }).click();
  await expect(page.getByTestId("period")).toHaveText("Dec 17 – Dec 23, 2026");
});

test("Before Tab: months before you connected say they're as the bank labeled them", async ({ page }) => {
  await open(page, "/?p=month&from=2026-11-01");
  await expect(page.getByTestId("before-tab-note")).toContainText("as the bank labeled it");
  await open(page, "/?p=custom&from=2026-11-01&to=2026-12-31");
  await expect(page.getByTestId("before-tab-note")).toContainText("Some of this");
  await expect(page.getByTestId("before-tab-note")).toContainText("as is");
  await open(page, DECEMBER);
  await expect(page.getByTestId("before-tab-note")).toHaveCount(0);
});

test("H6 payments to sort: a nudge with how many and how much, and Sort opens Activity's To sort on exactly them", async ({ page }) => {
  await open(page, DECEMBER);
  const nudge = page.getByTestId("need-category");
  await expect(nudge).toHaveText(/^To sort\s*\d+ payments? \(\$[\d,]+\.\d{2}\) with no category yet ?Sort →$/);
  const amount = await cents(nudge.locator('[data-slot="money"]'));
  const count = Number(/(\d+) payments?/.exec(await nudge.innerText())?.[1]);
  expect(amount, "December is all from the start date on: To sort is the No category line").toBe(
    await cents(page.locator('[data-testid="category"][data-category="No category"] [data-slot="money"]')),
  );
  // Anywhere on the count line opens the list, its start and top included: the ⓘ's tap area above never covers it.
  const link = page.getByTestId("need-category-link");
  const line = link.locator("span").first();
  await line.scrollIntoViewIfNeeded();
  const box = await line.boundingBox();
  for (const [x, y] of [[8, 2], [8, (box?.height ?? 0) / 2], [(box?.width ?? 0) / 2, 2]] as const) {
    const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px ?? 0, py ?? 0)?.closest("a")?.getAttribute("data-testid") ?? null, [(box?.x ?? 0) + x, (box?.y ?? 0) + y]);
    expect(hit, `a tap at ${x},${y} on the count line`).toBe("need-category-link");
  }
  // And the ⓘ keeps its own 44px: above the word, on it, and just under it all open its meaning.
  const term = page.getByTestId("need-category").locator('[data-slot="info-tip"]');
  const tb = await term.boundingBox();
  const cx = (tb?.x ?? 0) + (tb?.width ?? 0) / 2;
  for (const y of [(tb?.y ?? 0) - 10, (tb?.y ?? 0) + (tb?.height ?? 0) / 2, (tb?.y ?? 0) + (tb?.height ?? 0) + 8]) {
    const hit = await page.evaluate(([px, py]) => (document.elementFromPoint(px ?? 0, py ?? 0)?.closest('[data-slot="info-tip"]') ? "term" : null), [cx, y]);
    expect(hit, `a tap at y=${y} on the To sort term`).toBe("term");
  }
  const to = await tapThrough(page, link, DECEMBER);
  expect(to.url.searchParams.get("view")).toBe("sort");
  expect(to.url.searchParams.get("category")).toBeNull();
  // Its own chip, named as the nudge names it.
  await expect(page.getByRole("group", { name: "Show" }).getByRole("button", { name: "To sort", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("activity-summary")).toContainText(`To sort · This month · ${count} payment`);
  await expect(activityRows(page)).toHaveCount(count);
  expect(await cents(listYourSpend(page))).toBe(amount);
  await to.back();
});

test("H8 No category is one list: Home's line and Filters' No category list the same payments over days reaching before the start date", async ({ page }, testInfo) => {
  // November is before the start date (Dec 1): its rows are as the bank labeled them.
  const SPAN = "/?p=custom&from=2026-11-01&to=2026-12-31";
  await open(page, SPAN);
  const line = page.locator('[data-testid="category"][data-category="No category"]');
  const amount = await cents(line.locator('[data-slot="money"]'));
  const to = await tapThrough(page, line.getByRole("link"), SPAN);
  expect(to.url.searchParams.get("category")).toBe("none");
  // The list's line names the number and adds up to it; its chip says No category, as Filters' Category does.
  await expect(page.getByTestId("counted-heading")).toContainText("No category in Nov 1 – Dec 31, 2026: ");
  expect(await cents(page.getByTestId("counted-amount"))).toBe(amount);
  await expect(page.getByTestId("filter-chip").filter({ hasText: "No category" })).toBeVisible();
  const listed = await activityRows(page).count();
  // The same list from Filters' Category (what someone cleaning up would pick), with the same days.
  await open(page, "/activity?from=2026-11-01&to=2026-12-31&category=none");
  await expect(activityRows(page)).toHaveCount(listed);
  expect(await cents(listYourSpend(page))).toBe(amount);
  await screenshot(page, testInfo, "H8-no-category", { fullPage: false });
});

test("H9 Home names the period as Activity's chips do, with its dates under it", async ({ page }) => {
  await open(page, DECEMBER);
  await expect(page.getByTestId("period-name")).toHaveText("This month");
  await expect(page.getByTestId("period")).toHaveText("December 2026");
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page.getByTestId("period-name")).toHaveText("Last month");
  await expect(page.getByTestId("period")).toHaveText("November 2026");
  await open(page, "/?p=week&from=2026-12-27");
  await expect(page.getByTestId("period-name")).toHaveText("This week");
  await open(page, "/?p=year&from=2026-01-01");
  await expect(page.getByTestId("period-name")).toHaveText("This year");
  await expect(page.getByTestId("period")).toHaveText("2026");
  // A period no chip names is its dates alone.
  await open(page, "/?p=quarter&from=2026-10-01");
  await expect(page.getByTestId("period-name")).toHaveCount(0);
  await expect(page.getByTestId("period")).toHaveText("Oct – Dec 2026");
});

test("J13 Activity with an account but no payments points to Accounts, with no second Connect", async ({ page, workerEmail }) => {
  await runDecember(workerEmail, "--no-rows");
  await open(page, "/activity");
  // It doesn't promise payments are coming (the login may need reconnecting): it points to Accounts, which says.
  await expect(page.getByText("No payments yet")).toBeVisible();
  await expect(page.getByText(/connected|on their way/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Check Accounts" })).toHaveAttribute("href", "/accounts");
  await expect(page.getByRole("heading", { name: "Your spending lands here" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Connect a bank" })).toHaveCount(0);
});

test.describe("with no bank connected", () => {
  test.use({ expectedConsoleError: /status of 502/ });

  // Home and Activity say what will show up, and Connect a bank opens Plaid's window right there (no trip to Accounts).
  for (const [screen, path, title] of [
    ["Home", "/", "Connect a bank to see your month"],
    ["Activity", "/activity", "Your spending lands here"],
  ] as const) {
    test(`J13 ${screen} with no bank connected says what to do next, and does it in one tap`, async ({ page, workerEmail }, testInfo) => {
      await runDecember(workerEmail, "--wipe-only");
      const asked: unknown[] = [];
      await page.route("/api/plaid/link-token", async (route) => {
        asked.push(route.request().postDataJSON());
        await route.fulfill({ status: 502, json: { error: "Plaid is down" } });
      });
      await open(page, path);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByText("Read-only through Plaid. Tab can't move money.")).toBeVisible();
      await expectFitsWidth(page);
      await screenshot(page, testInfo, screen === "Home" ? "home-empty" : "activity-empty");
      await page.getByRole("button", { name: "Connect a bank" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Couldn't reach Plaid" })).toBeVisible();
      expect(asked).toEqual([{}]);
      expect(new URL(page.url()).pathname).toBe(path);
    });
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 Home on the made-up December fits the screen, ${colorScheme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    await open(page, DECEMBER);
    await expect(page.getByTestId("category").first()).toBeVisible();
    await expectFitsWidth(page);
    await screenshot(page, testInfo, colorScheme === "light" ? "home-december" : "home-december-dark");
  });
}

test("V7 Back to Home from another month, and from a row, shows Home's own numbers for its period", async ({ page }) => {
  await open(page, "/?p=month&from=2026-12-01");
  await expect(page.getByTestId("period")).toContainText("December 2026");
  const spend = await page.getByTestId("your-spend").innerText();
  const owed = await page.getByTestId("owed-to-you").innerText();
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page.getByTestId("period")).toContainText("November 2026");
  await page.goBack();
  await expect(page.getByTestId("period")).toContainText("December 2026");
  await expect(page.getByTestId("your-spend")).toHaveText(spend);
  await expect(page.getByTestId("owed-to-you")).toHaveText(owed);
  await page.getByRole("list", { name: "Recent rows" }).getByRole("link").first().click();
  await page.waitForURL(/\/activity\/[0-9a-f-]{36}/);
  await page.goBack();
  await expect(page.getByTestId("your-spend")).toHaveText(spend);
  await expect(page.getByTestId("owed-to-you")).toHaveText(owed);
});
