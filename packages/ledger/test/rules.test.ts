import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  asIsLabels,
  byRule,
  changedByYou,
  check,
  effectiveLabels,
  linkToShares,
  ME,
  payeeOf,
  payeeWords,
  retype,
  ruleFor,
  splitEven,
  totals,
  UTC,
  type Ledger,
  type PayeeRule,
  type Row,
} from "../src";
import { ledgerOf, must, row } from "./helpers";
import { apply, invariants, op, pick, start } from "./random-ledger";

const kalshi = (id: string, amount: number, more: Partial<Row> = {}): Row => row({ id, amount, name: "Kalshi", accountId: "college", bankCategoryId: "games", ...more });
const rule = (r: Partial<PayeeRule> & Pick<PayeeRule, "id">): PayeeRule => ({ payee: { name: "Kalshi", via: null, direction: null }, accountId: null, ...r });
const withRules = (l: Ledger, rules: PayeeRule[]): Ledger => ({ ...l, rules });
const nth = (l: Ledger, i: number): Row => l.rows[i] ?? expect.fail(`no row ${i}`);
const must1 = <T>(v: T | null): T => v ?? expect.fail("expected a value");

describe("RU. Payee rules", () => {
  test("RU1 a payee is the merchant as the row is called, or the person a Zelle or Venmo is with, and which way", () => {
    expect(payeeOf(row({ id: "a", amount: -25000, name: "Kalshi" }))).toEqual({ name: "Kalshi", via: null, direction: null });
    const zelle = row({ id: "z", amount: -120000, name: "Zelle payment to GREENPOINT MGMT 12345ABCD", party: "Greenpoint Mgmt", via: "Zelle" });
    expect(payeeOf(zelle)).toEqual({ name: "Greenpoint Mgmt", via: "Zelle", direction: "to" });
    expect(payeeWords(must1(payeeOf(zelle)))).toBe("Zelle to Greenpoint Mgmt");
    const venmo = row({ id: "v", amount: 2000, name: "Sam Park", party: "Sam Park", accountKind: "venmo" });
    expect(payeeWords(must1(payeeOf(venmo)))).toBe("Venmo from Sam Park");
    // A row you added is yours, not the bank's: no rule reaches it.
    expect(payeeOf(row({ id: "cash", amount: -1000, name: "Tacos", added: { how: "Cash" } }))).toBeNull();
  });

  test("RU2 exact payee only, case and spaces aside: never a guess", () => {
    const l = withRules(ledgerOf([kalshi("a", -100), kalshi("b", -100, { name: "  KALSHI " }), kalshi("c", -100, { name: "Kalshi payout" })]), [rule({ id: "r", type: "Transfer" })]);
    expect(l.rows.map((r) => effectiveLabels(l, r).type)).toEqual(["Transfer", "Transfer", "Spending"]);
    // A Zelle to a person is not a Zelle from them, nor a merchant of the same name.
    const to = row({ id: "to", amount: -500, name: "Zelle to Sam", party: "Sam Park", via: "Zelle" });
    const from = row({ id: "from", amount: 500, name: "Zelle from Sam", party: "Sam Park", via: "Zelle" });
    const shop = row({ id: "shop", amount: -500, name: "Sam Park" });
    const z = withRules(ledgerOf([to, from, shop]), [rule({ id: "z", payee: { name: "sam park", via: "Zelle", direction: "to" }, categoryId: "rent" })]);
    expect(z.rows.map((r) => effectiveLabels(z, r).categoryId)).toEqual(["rent", "restaurants", "restaurants"]);
  });

  test("RU3 order: your own change, then a rule, then the bank's category, then the as-is type", () => {
    const l0 = ledgerOf([kalshi("mine", -100), kalshi("ruled", -100), kalshi("bank", -100, { name: "Lilia" })]);
    const mine = { ...l0, labels: { mine: { ...asIsLabels(nth(l0, 0)), categoryId: "fun" } } };
    const l = withRules(mine, [rule({ id: "r", type: "Transfer", categoryId: "investing" })]);
    expect(effectiveLabels(l, nth(l, 0))).toMatchObject({ type: "Spending", categoryId: "fun" });
    expect(effectiveLabels(l, nth(l, 1))).toMatchObject({ type: "Transfer", categoryId: "investing" });
    expect(effectiveLabels(l, nth(l, 2))).toMatchObject({ type: "Spending", categoryId: "games" });
    expect(changedByYou(l, nth(l, 0))).toBe(true);
    expect(changedByYou(l, nth(l, 1))).toBe(false);
    expect(byRule(l, nth(l, 1))?.rule.id).toBe("r");
    expect(byRule(l, nth(l, 0))).toBeNull();
  });

  test("RU4 a rule on one account beats one on any account; a type that doesn't fit the row's way isn't set", () => {
    const l = withRules(ledgerOf([kalshi("college", -100), kalshi("sapphire", -100, { accountId: "sapphire" }), kalshi("in", 500)]), [
      rule({ id: "any", type: "Transfer" }),
      rule({ id: "one", accountId: "college", categoryId: "games2" }),
      rule({ id: "income", accountId: "venmo", type: "Income" }),
    ]);
    expect(ruleFor(l.rules, nth(l, 0))?.id).toBe("one");
    expect(effectiveLabels(l, nth(l, 0))).toMatchObject({ type: "Spending", categoryId: "games2" });
    expect(effectiveLabels(l, nth(l, 1))).toMatchObject({ type: "Transfer", categoryId: "games" });
    // Money in on Chase College: the any-account Transfer rule; an Income rule on money out never is.
    const out = withRules(ledgerOf([kalshi("out", -100)]), [rule({ id: "i", type: "Income" })]);
    expect(byRule(out, nth(out, 0))).toBeNull();
    // Never a Refund: that's one charge you pick.
    const refund = withRules(ledgerOf([kalshi("back", 100)]), [rule({ id: "rf", type: "Refund" })]);
    expect(byRule(refund, nth(refund, 0))).toBeNull();
  });

  test("RU5 a rule sets a type and a category, never a split: shares stay the row, just you", () => {
    const l = withRules(ledgerOf([kalshi("a", -25000)]), [rule({ id: "r", type: "Transfer", categoryId: null })]);
    expect(effectiveLabels(l, nth(l, 0))).toEqual({ type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -25000 }] });
  });

  test("RU6 a row money is linked from, or a refund points at, stays as it is whoever made it so", () => {
    const l0 = ledgerOf([row({ id: "dinner", amount: -6000 }), kalshi("pay", 3000)]);
    const split = must(splitEven(l0, "dinner", [ME, "alex"]));
    const linked = must(linkToShares(split.ledger, "pay", [{ share: { rowId: "dinner", person: "alex" } }])).ledger;
    const l = withRules(linked, [rule({ id: "r", type: "Transfer" })]);
    expect(changedByYou(l, nth(l, 1))).toBe(false);
    expect(byRule(l, nth(l, 1))).toBeNull();
    expect(effectiveLabels(l, nth(l, 1)).type).toBe("Payback");
    expect(check(l)).toEqual([]);
  });
});

/** Row names random rows take, and the rules random ledgers get: payees, accounts, types, categories. */
const NAMES = ["Kalshi", "Lilia", "Con Edison"];
const ruleArb = fc.record({
  id: fc.constantFrom("r1", "r2", "r3", "r4"),
  name: pick(NAMES),
  accountId: fc.constantFrom(null, "sapphire", "venmo"),
  type: fc.option(fc.constantFrom("Spending", "Income", "Transfer", "Payback" as const), { nil: undefined }),
  categoryId: fc.option(fc.constantFrom(null, "fun", "utilities"), { nil: undefined }),
});
type RuleIn = { id: string; name: string; accountId: string | null; type?: PayeeRule["type"] | undefined; categoryId?: string | null | undefined };
const ruleOf = (r: RuleIn): PayeeRule => ({
  id: r.id,
  payee: { name: r.name, via: null, direction: null },
  accountId: r.accountId,
  ...(r.type !== undefined ? { type: r.type } : {}),
  ...(r.categoryId !== undefined ? { categoryId: r.categoryId } : {}),
});
/** A random ledger (splits, links, refunds, drops), its rows named after a few payees, with random rules (one per payee and account). */
const ruled = fc
  .tuple(start, fc.array(op, { maxLength: 15 }), fc.array(pick(NAMES), { minLength: 10, maxLength: 10 }), fc.array(ruleArb, { maxLength: 4 }))
  .map(([l0, ops, names, rules]) => {
    const l = ops.reduce(apply, l0);
    const named: Ledger = { ...l, rows: l.rows.map((r, i) => ({ ...r, name: names[i % names.length] ?? "Kalshi" })) };
    // One rule per payee and account, and per id, as the write path keeps them.
    const seen = new Set<string>();
    const kept = rules.map(ruleOf).filter((r) => {
      const keys = [`scope|${r.payee.name}|${r.accountId}`, `id|${r.id}`];
      if (keys.some((k) => seen.has(k))) return false;
      keys.forEach((k) => seen.add(k));
      return true;
    });
    return { ledger: named, rules: kept };
  });

describe("RU. Payee rules, on random ledgers", () => {
  test("RU7 2,000 random ledgers: a rule never overrides a change you made yourself", async () => {
    await fc.assert(
      fc.property(ruled, ({ ledger, rules }) => {
        const l = withRules(ledger, rules);
        for (const r of l.rows) if (changedByYou(l, r)) expect(effectiveLabels(l, r)).toBe(l.labels[r.id]);
      }),
      { numRuns: 2_000 },
    );
  });

  test("RU8 2,000 random ledgers: deleting a rule puts every row back exactly as it was without it", async () => {
    await fc.assert(
      fc.property(ruled, fc.nat(), ({ ledger, rules }, which) => {
        if (rules.length === 0) return;
        const gone = rules[which % rules.length];
        if (!gone) return;
        const without = withRules(ledger, rules.filter((r) => r !== gone));
        const before = without.rows.map((r) => effectiveLabels(without, r));
        const made = withRules(ledger, rules);
        // Deleting it: the ledger with it, taken off again.
        const deleted = withRules(made, (made.rules ?? []).filter((r) => r.id !== gone.id));
        expect(deleted.rows.map((r) => effectiveLabels(deleted, r))).toEqual(before);
        expect(totals(deleted, { tz: UTC })).toEqual(totals(without, { tz: UTC }));
      }),
      { numRuns: 2_000 },
    );
  });

  test("RU9 2,000 random ledgers with rules keep every money invariant, and change only a row's type and category", async () => {
    await fc.assert(
      fc.property(ruled, ({ ledger, rules }) => {
        const l = withRules(ledger, rules);
        invariants(l);
        for (const r of l.rows) {
          const ruledLabels = effectiveLabels(l, r);
          const plain = effectiveLabels(ledger, r);
          // Only type and category move; shares, mode and the rest are the row's own.
          expect(ruledLabels).toEqual({ ...retype(plain, ruledLabels.type), categoryId: ruledLabels.categoryId });
          if (byRule(l, r) === null) expect(ruledLabels).toEqual(plain);
        }
      }),
      { numRuns: 2_000 },
    );
  });
});
