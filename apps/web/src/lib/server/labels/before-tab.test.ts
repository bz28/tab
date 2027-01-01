import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME, NEW_YORK, totals, UNCATEGORIZED } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { moneyInFor, rowSheet } from "@/lib/labels/sheets";
import { homeView } from "@/lib/server/screens/home";
import { activityPage, filterRows } from "@/lib/server/screens/activity";
import { insightsView } from "@/lib/server/screens/insights";
import { periodFilters } from "@/lib/tab/home";
import { activityHref, lineFilters } from "@/lib/tab/insights";
import { filtersToQuery, linkOffer, NO_CATEGORY, noFilters, rowById } from "@/lib/tab/views";

import { december, type December } from "./test-helpers";

/**
 * Before your start date, rows stay as the bank labeled them
 * (docs/decisions/2026-12-30_before_your_start_date.md): the made-up December
 * plus November's money in and transfers, through the real load and read, in
 * a real Postgres. Named by case ID (docs/test_cases.md).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const YEAR = { kind: "year" as const, from: "2026-01-01", to: "2026-12-31" };
const NOVEMBER = { kind: "month" as const, from: "2026-11-01", to: "2026-11-30" };
const TODAY = "2026-12-29";
const OLD_MONEY_IN = [
  "nov-paycheck",
  "nov-casino",
  "nov-delta-refund",
  "nov-card-payment-in",
  "nov-auto-loan-credit",
  "nov-cash-advance",
  "nov-venmo-sam-income",
  "nov-zelle-jordan-income",
  "nov-venmo-alex",
  "nov-zelle-sam",
];

describe.skipIf(!serverUrl)("before your start date", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => {
    d = await december(testDb.db);
    await d.addNovember();
  };

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  test("G15 each old row comes in as the bank labeled it: its type, grey, not in To review", async () => {
    await fresh();
    const tab = await d.view();
    const type = (id: string) => tab.rows.find((r) => r.row.id === d.row(id))?.labels.type;
    expect(Object.fromEntries([...OLD_MONEY_IN, "nov-zelle-to-jordan", "nov-card-payment-out"].map((id) => [id, type(id)]))).toEqual({
      "nov-paycheck": "Income",
      "nov-casino": "Income",
      "nov-delta-refund": "Refund",
      "nov-card-payment-in": "Transfer",
      "nov-auto-loan-credit": "Transfer",
      "nov-cash-advance": "Transfer",
      "nov-venmo-sam-income": "Income",
      "nov-zelle-jordan-income": "Income",
      "nov-venmo-alex": "Transfer",
      "nov-zelle-sam": "Transfer",
      "nov-zelle-to-jordan": "Spending",
      "nov-card-payment-out": "Transfer",
    });
    // The card payment's two sides paired (the sync's own labels): still grey, as the bank labeled them.
    expect(rowById(tab, d.row("nov-card-payment-out"))?.pairedWith).toBe(d.row("nov-card-payment-in"));
    for (const id of [...OLD_MONEY_IN, "nov-zelle-to-jordan", "nov-card-payment-out"]) {
      expect(rowById(tab, d.row(id))?.asBankLabeled).toBe(true);
      expect(tab.toReview).not.toContain(d.row(id));
    }
  });

  test("G16 Home's Not linked yet and Activity's Not linked list only money in from the start date on", async () => {
    const plain = await december(testDb.db);
    await plain.pair();
    const without = homeView(await plain.view(), YEAR, TODAY).moneyLeft;
    await fresh();
    const tab = await d.view();
    // Exactly what December alone has waiting: November's money in adds nothing.
    expect(homeView(tab, YEAR, TODAY).moneyLeft).toEqual(without);
    expect(without.payments).toBeGreaterThan(0);
    const notLinked = filterRows(tab, { ...noFilters, view: "left" }).map((v) => v.row.id);
    for (const id of OLD_MONEY_IN) expect(notLinked).not.toContain(d.row(id));
    expect(notLinked).toContain(d.row("venmo-alex-160"));
  });

  test("G16 a year reaching before your start date asks a category only of rows from it on", async () => {
    await fresh();
    // A November row with no category: as the bank labeled it, never asked about.
    await d.ok({ kind: "setCategory", rowId: d.row("nov-dinner"), categoryId: null });
    const tab = await d.view();
    const december = homeView(tab, { kind: "month", from: "2026-12-01", to: "2026-12-31" }, TODAY).needCategory;
    const year = homeView(tab, YEAR, TODAY).needCategory;
    expect(december.payments).toBeGreaterThan(0);
    // The labeled November dinner (no category now, and yours) counts; the untouched November rows never do.
    expect(year.payments).toBe(december.payments + 1);
    expect(year.cents).toBe(december.cents + 12000);
    const listed = filterRows(tab, { ...noFilters, from: YEAR.from, to: YEAR.to, view: "sort" }).map((v) => v.row.id);
    expect(listed).toContain(d.row("nov-dinner"));
    expect(listed).not.toContain(d.row("nov-venmo-alex"));
  });

  test("H8 No category is one list: Home's line, Insights' line and Activity's No category filter agree for a period from before the start date; To sort is the nudge's", async () => {
    await fresh();
    const tab = await d.view();
    // Home's No category line: the ledger's your spend with no category over the year.
    const home = totals(tab.state.ledger, { from: YEAR.from, to: YEAR.to, tz: NEW_YORK }).yourSpendByCategory[UNCATEGORIZED] ?? 0;
    const insights = insightsView(tab, YEAR, null, TODAY).lines.find((l) => l.key === UNCATEGORIZED);
    expect(insights?.now).toBe(home);
    // Activity's No category filter, as the Filters sheet sets it, and as Home's and Insights' lines open it.
    const filter = activityPage(tab, filtersToQuery(periodFilters(YEAR, { category: NO_CATEGORY })), 5_000);
    const opened = activityPage(tab, activityHref(YEAR, lineFilters(insights!)).slice("/activity".length), 5_000);
    for (const page of [filter, opened]) {
      expect(page.count).toBe(insights?.payments);
      expect(page.listed.yourSpend).toBe(home);
    }
    // It reaches before the start date: November's rows as the bank labeled them are in it, greyed.
    const rows = filterRows(tab, periodFilters(YEAR, { category: NO_CATEGORY }));
    expect(rows.some((v) => v.asBankLabeled)).toBe(true);
    // To sort (the nudge and its list) leaves exactly those out, and is what the nudge says.
    const toSort = filterRows(tab, periodFilters(YEAR, { view: "sort" }));
    expect(toSort.map((v) => v.row.id)).toEqual(rows.filter((v) => !v.asBankLabeled).map((v) => v.row.id));
    const nudge = homeView(tab, YEAR, TODAY).needCategory;
    expect(nudge.payments).toBe(toSort.length);
    expect(nudge.payments).toBeLessThan(rows.length);
  });

  test("G17 an old row you edit behaves like any other: label it a Payback and its $X left counts", async () => {
    await fresh();
    await d.ok({ kind: "setType", rowId: d.row("nov-zelle-sam"), type: "Payback" });
    const tab = await d.view();
    expect(rowById(tab, d.row("nov-zelle-sam"))?.asBankLabeled).toBe(false);
    expect(tab.moneyLeft).toContainEqual({ rowId: d.row("nov-zelle-sam"), left: 2500 });
    expect(filterRows(tab, { ...noFilters, view: "left" }).map((v) => v.row.id)).toContain(d.row("nov-zelle-sam"));
  });

  test("N17 Paid me back's Link a transaction: their payments, then other money in, then Income last (paychecks never bury a payback)", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "notPayback", paymentRowId: d.row("venmo-jordan-gift") });
    const list = moneyInFor(await d.state(), d.person("alex"));
    const group = (m: (typeof list)[number]) => (m.theirs ? 0 : m.income ? 2 : 1);
    expect(list.map(group)).toEqual([...list.map(group)].sort((a, b) => a - b));
    expect(list.find((m) => m.id === d.row("nov-paycheck"))?.income).toBe(true);
    expect(list.find((m) => m.id === d.row("venmo-jordan-gift"))?.income).toBe(true);
    expect(list.some((m) => group(m) === 1)).toBe(true);
    // Newest first within each group.
    for (const g of [0, 1, 2]) {
      const dates = list.filter((m) => group(m) === g).map((m) => m.date);
      expect(dates).toEqual([...dates].sort().reverse());
    }
  });

  test("G17 G19 an old Venmo from Alex is offered to link by hand; linked, it's a Payback that pays his share", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    const state = await d.state();
    const offered = moneyInFor(state, d.person("alex")).map((m) => m.id);
    expect(offered).toContain(d.row("nov-venmo-alex"));
    expect(offered).toContain(d.row("nov-zelle-sam"));
    for (const id of ["nov-delta-refund", "nov-card-payment-in", "nov-auto-loan-credit", "nov-cash-advance"]) expect(offered).not.toContain(d.row(id));
    // From the payment's side too: the row offers its Link sheet, and the sheet takes links.
    expect(linkOffer(rowById(await d.view(), d.row("nov-venmo-alex"))!).linkable).toBe(true);
    expect(rowSheet(state, d.row("nov-venmo-alex"))?.canPayBack).toBe(true);
    await d.ok({ kind: "link", paymentRowId: d.row("nov-venmo-alex"), picks: [{ share: d.share("dinner-tacos", "alex") }] });
    const tab = await d.view();
    const venmo = rowById(tab, d.row("nov-venmo-alex"))!;
    expect(venmo.labels.type).toBe("Payback");
    expect(venmo.asBankLabeled).toBe(false);
    expect(venmo.left).toBe(500);
    expect(tab.moneyLeft).toContainEqual({ rowId: d.row("nov-venmo-alex"), left: 500 });
  });

  test("G18 November's totals are the bank's: purchases (a Zelle to a friend too) less merchant refunds, income as the bank says, the rest nowhere", async () => {
    await fresh();
    const nov = await d.view({ from: NOVEMBER.from, to: NOVEMBER.to });
    expect(nov.totals.yourSpendByCategory).toEqual({ [d.category("groceries")]: 8640, [d.category("restaurants")]: 12000, [d.category("travel")]: -1240, uncategorized: 1800 });
    expect(nov.totals.totalPaid).toBe(8640 - 1240 + 12000 + 1800);
    expect(nov.totals.income).toBe(240000 + 40000 + 2700 + 2200);
    expect(homeView(nov, NOVEMBER, TODAY).beforeTab).toBe("all");
  });

  test("G20 from your start date on, money that can't be a person keeps its type and doesn't ask; money that could be is a Payback in To review", async () => {
    await fresh();
    const arrive = (name: string, amount: number, primary: string, detailed: string, account = "checking") =>
      d.arrive({ name, amount, bankCategory: primary, date: "2026-12-27", account, raw: { fixture: true, personal_finance_category: { primary, detailed } } });
    const quiet = {
      loan: await arrive("Toyota Financial", 41200, "LOAN_PAYMENTS", "LOAN_PAYMENTS_OTHER_PAYMENT"),
      advance: await arrive("Cash advance", 25000, "LOAN_DISBURSEMENTS", "LOAN_DISBURSEMENTS_CASH_ADVANCES", "sapphire"),
      paycheck: await arrive("Acme Payroll", 240000, "INCOME", "INCOME_WAGES"),
      winnings: await arrive("Borgata", 40000, "ENTERTAINMENT", "ENTERTAINMENT_CASINOS_AND_GAMBLING"),
      refund: await arrive("Delta", 9200, "TRAVEL", "TRAVEL_FLIGHTS", "sapphire"),
    };
    const asks = {
      zelle: await arrive("Zelle from Sam Park", 2500, "TRANSFER_IN", "TRANSFER_IN_ACCOUNT_TRANSFER"),
      venmoIncome: await arrive("Sam Park", 2700, "INCOME", "INCOME_OTHER_INCOME", "venmo"),
      zelleIncome: await arrive("Zelle from Jordan Lee", 2200, "INCOME", "INCOME_OTHER_INCOME"),
    };
    const tab = await d.view();
    const type = (id: string) => tab.rows.find((r) => r.row.id === id)?.labels.type;
    expect(Object.values(quiet).map(type)).toEqual(["Transfer", "Transfer", "Income", "Income", "Refund"]);
    for (const id of Object.values(quiet)) {
      expect(tab.toReview).not.toContain(id);
      expect(tab.moneyLeft.map((m) => m.rowId)).not.toContain(id);
    }
    for (const id of Object.values(asks)) {
      expect(type(id)).toBe("Payback");
      expect(tab.toReview).toContain(id);
      expect(tab.moneyLeft.map((m) => m.rowId)).toContain(id);
    }
  });

  test("G19 a category on an old Zelle in, a pair undone on it, or a Transfer you pick leaves it linkable by hand (its quiet type)", async () => {
    await fresh();
    await d.ok({ kind: "setCategory", rowId: d.row("nov-zelle-sam"), categoryId: d.category("gifts") });
    let state = await d.state();
    expect(moneyInFor(state, d.person("sam")).map((m) => m.id)).toContain(d.row("nov-zelle-sam"));
    expect(rowSheet(state, d.row("nov-zelle-sam"))?.canPayBack).toBe(true);
    // Unpairing writes the row's as-is type back (a quiet Transfer): still linkable.
    await d.ok({ kind: "unpair", hiddenRowId: d.row("nov-card-payment-out") });
    state = await d.state();
    expect(rowSheet(state, d.row("nov-card-payment-in"))?.canPayBack).toBe(false);
    await d.ok({ kind: "setType", rowId: d.row("nov-venmo-alex"), type: "Transfer" });
    state = await d.state();
    expect(rowSheet(state, d.row("nov-venmo-alex"))?.canPayBack).toBe(true);
  });
});
