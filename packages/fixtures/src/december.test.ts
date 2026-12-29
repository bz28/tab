import {
  applyRefund,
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
  type Ledger,
  type Result,
} from "@tab/ledger";
import { describe, expect, test } from "vitest";
import { accounts, categories, december, people, START_DATE } from "./december";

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
      expect(accountIds.has(r.accountId)).toBe(true);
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
