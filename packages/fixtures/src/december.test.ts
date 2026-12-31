import {
  applyRefund,
  asIsType,
  canPayBack,
  OWN_MONEY_MOVES,
  setRestIsIncome,
  withMoneyLeft,
  carryOver,
  check,
  effectiveLabels,
  leftOnPayment,
  linkToPerson,
  linkToShares,
  ME,
  NEW_YORK,
  owedToYou,
  personCard,
  purchaseDate,
  splitCustom,
  splitEven,
  totals,
  type Labels,
  type Ledger,
  type Result,
  type Row,
} from "@tab/ledger";
import { describe, expect, test } from "vitest";
import { accounts, beforeTabRows, categories, december, people, START_DATE } from "./december";

const must = <T>(r: Result<T>): T => {
  if (!r.ok) expect.fail(JSON.stringify(r.error));
  return r.value;
};
const DEC = { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK };
const JAN = { from: "2027-01-01", to: "2027-01-31", tz: NEW_YORK };
const share = (rowId: string, person: string) => ({ rowId, person });

describe("the fake December", () => {
  test("is fake, well formed and sound", () => {
    expect(people.map((p) => p.name)).toEqual(["Alex Chen", "Sam Park", "Jordan Lee"]);
    expect(accounts.map((a) => `${a.name} ${a.mask ?? ""}`.trim())).toEqual(["Chase Checking 0193", "Chase Sapphire 4821", "Venmo"]);
    const ids = december.rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const accountIds = new Set(accounts.map((a) => a.id));
    const categoryIds = new Set(categories.map((c) => c.id));
    for (const r of december.rows) {
      expect(r.accountId !== null && accountIds.has(r.accountId)).toBe(true);
      if (r.bankCategoryId !== null) expect(categoryIds.has(r.bankCategoryId)).toBe(true);
    }
    expect(check(december)).toEqual([]);
  });

  test("A3 rows before the start date are as is: 100% yours, the bank's category", () => {
    const old = december.rows.filter((r) => purchaseDate(r, NEW_YORK) < START_DATE);
    expect(old.map((r) => r.id)).toEqual(["nov-whole-foods", "nov-dinner"]);
    for (const r of old) {
      expect(effectiveLabels(december, r)).toMatchObject({ categoryId: r.bankCategoryId, shares: [{ person: ME, amount: r.amount }] });
    }
  });

  test("C1 and H2 the tickets: December spend $60, January $0; Sam owes until Jan 2, then today's $0", () => {
    let l: Ledger = must(
      splitCustom(december, "tickets", [
        { person: ME, amount: -6000 },
        { person: "alex", amount: -7000 },
        { person: "sam", amount: -7000 },
      ]),
    ).ledger;
    l = must(linkToShares(l, "venmo-alex-tickets", [{ share: share("tickets", "alex") }])).ledger;
    expect(owedToYou(l).byPerson.sam).toBe(7000);
    l = must(linkToShares(l, "venmo-sam-jan2", [{ share: share("tickets", "sam") }])).ledger;
    const ticketsOnly = { ...l, rows: l.rows.filter((r) => ["tickets", "venmo-alex-tickets", "venmo-sam-jan2"].includes(r.id)) };
    expect(totals(ticketsOnly, DEC).yourSpend).toBe(6000);
    expect(totals(ticketsOnly, JAN).yourSpend).toBe(0);
    expect(owedToYou(l).byPerson.sam).toBe(0);
  });

  test("C3 the $150 Venmo covers three shares", () => {
    let l = must(
      splitCustom(december, "tickets", [
        { person: ME, amount: -9000 },
        { person: "alex", amount: -5000 },
        { person: "sam", amount: -6000 },
      ]),
    ).ledger;
    l = must(splitEven(l, "dinner-tacos", [ME, "alex"])).ledger;
    l = must(
      linkToShares(l, "venmo-alex-150", [{ share: share("tickets", "alex") }, { share: share("tickets", "sam") }, { share: share("dinner-tacos", "alex") }]),
    ).ledger;
    expect(leftOnPayment(l, "venmo-alex-150")).toBe(0);
    expect(personCard(l, "alex").owesYou).toBe(4000); // only the $40 starting balance is left
    expect(personCard(l, "sam").owesYou).toBe(0);
  });

  test("C10 and G12 $120 to Alex as a person settles his starting balance first", () => {
    const l0 = must(splitEven(december, "dinner-tacos", [ME, "alex"])).ledger;
    const { links } = must(linkToPerson(l0, "venmo-alex-120", "alex", NEW_YORK));
    expect(links.map((s) => [s.share, s.amount])).toEqual([
      [{ startingBalanceId: "alex-before-tab" }, 4000],
      [share("dinner-tacos", "alex"), 4000],
    ]);
  });

  test("G2 the Carbone refund", () => {
    const l0 = must(splitEven(december, "carbone", [ME, "sam"])).ledger;
    const l = must(applyRefund(l0, "carbone-refund", "carbone")).ledger;
    expect(personCard(l, "sam").owesYou).toBe(3000);
  });

  test("E2 (math) the Lilia tip: $40 pending split 2 posts as $48, $24 each", () => {
    const l0 = must(splitEven(december, "lilia-pending", [ME, "alex"])).ledger;
    const l = must(carryOver(l0, "lilia-pending", "lilia-posted")).ledger;
    expect(l.labels["lilia-posted"]?.shares.map((s) => s.amount)).toEqual([-2400, -2400]);
  });

  test("H4 the 11:30pm Dec 31 bar tab counts in December", () => {
    const nye = december.rows.find((r) => r.id === "nye-bar");
    if (!nye) expect.fail("no nye-bar row");
    expect(purchaseDate(nye, NEW_YORK)).toBe("2026-12-31");
    expect(totals({ ...december, rows: [nye] }, DEC).yourSpend).toBe(6500);
  });
});

/** What main typed an untouched row as, before one table: your own money moving a Transfer, else Spending out and Payback in. */
const mainType = (r: Row) => (r.bankDetail !== undefined && OWN_MONEY_MOVES.includes(r.bankDetail) ? "Transfer" : r.amount < 0 ? "Spending" : "Payback");
const kindOf = new Map(accounts.map((a) => [a.id, a.kind]));
/** Rows as loading marks them: before Tab or not from the start date, and the kind of account they're on. */
const loaded = (rows: Row[]): Row[] =>
  rows.map((r): Row => {
    const kind = r.accountId === null ? undefined : kindOf.get(r.accountId);
    return { ...r, beforeTab: purchaseDate(r, NEW_YORK) < START_DATE, ...(kind ? { accountKind: kind } : {}) };
  });

/** The December with November's money in added. */
const twoMonths: Ledger = { ...december, rows: loaded([...december.rows, ...beforeTabRows]) };
const NOV = { from: "2026-11-01", to: "2026-11-30", tz: NEW_YORK };
const rowOf = (l: Ledger, id: string) => l.rows.find((r) => r.id === id) ?? expect.fail(`no row ${id}`);
const typeOf = (l: Ledger, id: string) => effectiveLabels(l, rowOf(l, id)).type;

describe("one table for every row; the start date only quiets money that could be a person", () => {
  test("G15 each untouched November row takes its type from the bank's words, never a Payback", () => {
    const types = Object.fromEntries(beforeTabRows.map((r) => [r.id, typeOf(twoMonths, r.id)]));
    expect(types).toEqual({
      "nov-paycheck": "Income",
      "nov-casino": "Income",
      "nov-delta-refund": "Refund",
      "nov-card-payment-in": "Transfer",
      "nov-auto-loan-credit": "Transfer",
      "nov-cash-advance": "Transfer",
      "nov-venmo-sam-income": "Income",
      "nov-card-payment-out": "Transfer",
      "nov-zelle-jordan-income": "Income",
      "nov-venmo-alex": "Transfer",
      "nov-zelle-sam": "Transfer",
      "nov-zelle-to-jordan": "Spending",
    });
  });

  test("G15 the same rows from your start date on: what can't be a person keeps its type; what could be one is a Payback that asks", () => {
    const inDecember = (id: string) => asIsType({ ...rowOf(twoMonths, id), beforeTab: false });
    for (const id of ["nov-paycheck", "nov-casino"]) expect(inDecember(id)).toBe("Income");
    expect(inDecember("nov-delta-refund")).toBe("Refund");
    for (const id of ["nov-card-payment-in", "nov-auto-loan-credit", "nov-cash-advance"]) expect(inDecember(id)).toBe("Transfer");
    for (const id of ["nov-venmo-sam-income", "nov-zelle-jordan-income", "nov-venmo-alex", "nov-zelle-sam"]) expect(inDecember(id)).toBe("Payback");
    expect(inDecember("nov-zelle-to-jordan")).toBe("Spending");
  });

  test("G15 money out is typed exactly as main typed it, on every row and date", () => {
    for (const r of twoMonths.rows.filter((x) => x.amount < 0)) {
      expect(asIsType(r)).toBe(mainType(r));
      expect(asIsType({ ...r, beforeTab: !r.beforeTab })).toBe(mainType(r));
    }
  });

  test("G16 Not linked yet counts only rows from the start date on: no old money in is \"$X left\"", () => {
    const left = withMoneyLeft(twoMonths).map((m) => m.rowId);
    for (const r of beforeTabRows) expect(left).not.toContain(r.id);
    // December's untouched money in still waits, exactly as it did without November's.
    expect(left).toEqual(withMoneyLeft({ ...december, rows: loaded(december.rows) }).map((m) => m.rowId));
    expect(left).toContain("venmo-alex-160");
  });

  test("G17 an old row you edit behaves like any other: linked by hand it's a Payback; labeled one, its rest waits", () => {
    const alex = must(splitEven(twoMonths, "nov-dinner", [ME, "alex"])).ledger;
    const linked = must(linkToShares(alex, "nov-venmo-alex", [{ share: share("nov-dinner", "alex"), amount: 4500 }])).ledger;
    expect(typeOf(linked, "nov-venmo-alex")).toBe("Payback");
    expect(personCard(linked, "alex").owesYou).toBe(6000 - 4500 + 4000);
    expect(check(linked)).toEqual([]);
    const waiting = must(setRestIsIncome(twoMonths, "nov-zelle-sam", false));
    expect(withMoneyLeft(waiting)).toContainEqual({ rowId: "nov-zelle-sam", left: 2500 });
  });

  test("G18 November's totals match the bank's: purchases (a Zelle to a friend too) less merchant refunds, income as the bank says, the rest nowhere", () => {
    const t = totals(twoMonths, NOV);
    expect(t.yourSpendByCategory).toEqual({ groceries: 8640, restaurants: 12000, travel: -1240, uncategorized: 1800 });
    expect(t.yourSpend).toBe(8640 + 12000 - 1240 + 1800);
    expect(t.totalPaid).toBe(t.yourSpend);
    expect(t.paidForOthers).toBe(0);
    expect(t.income).toBe(240000 + 40000 + 2700 + 2200);
    expect(totals(twoMonths, DEC)).toEqual(totals({ ...december, rows: loaded(december.rows) }, DEC));
  });

  test("G19 old money in that could be a person can still be linked by hand; nothing else old can", () => {
    const offered = beforeTabRows.filter((r) => canPayBack(twoMonths, rowOf(twoMonths, r.id))).map((r) => r.id);
    // Income can always pay a share back, as from the start date on.
    expect(offered).toEqual(["nov-paycheck", "nov-casino", "nov-venmo-sam-income", "nov-zelle-jordan-income", "nov-venmo-alex", "nov-zelle-sam"]);
    // Its quiet type, whoever wrote it (a category, a pair's label, a Transfer you pick), keeps it linkable by hand;
    // Payback or Income always can; any other type can't.
    const zelle = rowOf(twoMonths, "nov-zelle-sam");
    const categorized: Labels = { ...effectiveLabels(twoMonths, zelle), categoryId: "gifts" };
    expect(canPayBack({ ...twoMonths, labels: { "nov-zelle-sam": categorized } }, zelle)).toBe(true);
    const income: Labels = { ...effectiveLabels(twoMonths, zelle), type: "Income" };
    expect(canPayBack({ ...twoMonths, labels: { "nov-zelle-sam": income } }, zelle)).toBe(true);
    const transfer: Labels = { ...effectiveLabels(twoMonths, zelle), type: "Transfer" };
    expect(canPayBack({ ...twoMonths, labels: { "nov-zelle-sam": transfer } }, zelle)).toBe(true);
    // One filed as INCOME is quiet as Income: a Transfer you pick isn't its quiet type, so it can't.
    const asIncome = rowOf(twoMonths, "nov-zelle-jordan-income");
    const picked: Labels = { ...effectiveLabels(twoMonths, asIncome), type: "Transfer" };
    expect(canPayBack({ ...twoMonths, labels: { "nov-zelle-jordan-income": picked } }, asIncome)).toBe(false);
    const refund: Labels = { ...effectiveLabels(twoMonths, zelle), type: "Refund" };
    expect(canPayBack({ ...twoMonths, labels: { "nov-zelle-sam": refund } }, zelle)).toBe(false);
  });
});

/**
 * Two years before the start date, made up (fake rows, invented counts and amounts) with every kind a long history has:
 * card payments arriving, credits on a car loan beside its payments, casino winnings, cash advances, merchant credits,
 * paychecks, Zelles in, friends' Venmos (some filed as INCOME), Venmos and Zelles to friends, and spending.
 * Spread over 2025 and 2026, every amount whole cents.
 */
function shapedHistory(): Row[] {
  const rows: Row[] = [];
  const spread = (id: string, count: number, total: number, fields: Partial<Row> & Pick<Row, "accountId">, sign = 1) => {
    for (let i = 0; i < count; i++) {
      const cents = Math.floor(total / count) + (i < total % count ? 1 : 0);
      const year = i % 2 === 0 ? "2025" : "2026";
      const month = String((i % 11) + 1).padStart(2, "0");
      rows.push({ id: `${id}-${i}`, currency: "USD", pending: false, name: id, postedDate: `${year}-${month}-15`, bankCategoryId: null, ...fields, amount: sign * cents });
    }
  };
  spread("card-payment-in", 40, 3000000, { accountId: "sapphire", bankCategory: "LOAN_PAYMENTS", bankDetail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
  spread("auto-loan-credit", 12, 600000, { accountId: "checking", bankCategory: "LOAN_PAYMENTS", bankDetail: "LOAN_PAYMENTS_OTHER_PAYMENT" });
  spread("auto-loan-payment", 12, 600000, { accountId: "checking", bankCategory: "LOAN_PAYMENTS", bankDetail: "LOAN_PAYMENTS_CAR_PAYMENT", bankCategoryId: "fees" }, -1);
  spread("casino", 10, 250000, { accountId: "checking", bankCategory: "ENTERTAINMENT", bankDetail: "ENTERTAINMENT_CASINOS_AND_GAMBLING" });
  spread("cash-advance", 4, 90000, { accountId: "sapphire", bankCategory: "LOAN_DISBURSEMENTS", bankDetail: "LOAN_DISBURSEMENTS_CASH_ADVANCES" });
  spread("merchant-credit", 16, 160000, { accountId: "sapphire", bankCategory: "FOOD_AND_DRINK", bankDetail: "FOOD_AND_DRINK_RESTAURANT", bankCategoryId: "restaurants" });
  spread("paycheck", 24, 7200000, { accountId: "checking", bankCategory: "INCOME", bankDetail: "INCOME_WAGES", bankCategoryId: "income" });
  spread("zelle-in", 30, 240000, { accountId: "checking", name: "Zelle from Sam Park", bankCategory: "TRANSFER_IN", bankDetail: "TRANSFER_IN_ACCOUNT_TRANSFER" });
  spread("venmo-in-income", 12, 36000, { accountId: "venmo", name: "Alex Chen", bankCategory: "INCOME", bankDetail: "INCOME_OTHER_INCOME" });
  spread("venmo-to-friends", 120, 480000, { accountId: "venmo", name: "Jordan Lee", bankCategory: "TRANSFER_OUT", bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER" }, -1);
  spread("zelle-to-friends", 10, 60000, { accountId: "checking", name: "Zelle payment to Sam Park", bankCategory: "TRANSFER_OUT", bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER" }, -1);
  spread("cash-advance-out", 4, 90000, { accountId: "checking", name: "Payment to card", bankCategory: "LOAN_DISBURSEMENTS", bankDetail: "LOAN_DISBURSEMENTS_CASH_ADVANCES" }, -1);
  spread("restaurants", 200, 1600000, { accountId: "sapphire", bankCategory: "FOOD_AND_DRINK", bankDetail: "FOOD_AND_DRINK_RESTAURANT", bankCategoryId: "restaurants" }, -1);
  return loaded(rows);
}

describe("G18 two years shaped like a real history, before the start date", () => {
  const history = shapedHistory();
  const asNow: Ledger = { ...december, rows: history };
  // main: every untouched row typed by `mainType`, as main's as-is labels were.
  const asMain: Ledger = {
    ...december,
    rows: history,
    labels: Object.fromEntries(history.map((r) => [r.id, { type: mainType(r), categoryId: r.bankCategoryId, mode: "even" as const, shares: [{ person: ME, amount: r.amount }] }])),
  };
  const year = (y: string) => ({ from: `${y}-01-01`, to: `${y}-12-31`, tz: NEW_YORK });
  const sumOf = (prefix: string, y: string) =>
    history.filter((r) => r.id.startsWith(`${prefix}-`) && r.postedDate.startsWith(y)).reduce((total, r) => total + r.amount, 0);

  test.each(["2025", "2026"])("G18 %s: money out counts as on main (friends' Venmos and Zelles too); only merchant credits lower spend; income is the bank's", (y) => {
    const before = totals(asMain, year(y));
    const after = totals(asNow, year(y));
    expect(before.yourSpend - after.yourSpend).toBe(sumOf("merchant-credit", y));
    expect(after.yourSpend).toBe(-["restaurants", "auto-loan-payment", "venmo-to-friends", "zelle-to-friends", "cash-advance-out"].reduce((t, p) => t + sumOf(p, y), 0) - sumOf("merchant-credit", y));
    expect(before.income).toBe(0);
    expect(after.income).toBe(sumOf("paycheck", y) + sumOf("casino", y) + sumOf("venmo-in-income", y));
    expect(withMoneyLeft(asNow)).toEqual([]);
    expect(withMoneyLeft(asMain).length).toBe(history.filter((r) => r.amount > 0 && !r.id.startsWith("card-payment-in")).length);
  });
});
