import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  applyRefund,
  asIsLabels,
  byRule,
  changedByYou,
  check,
  effectiveLabels,
  linkToShares,
  ME,
  payeeOf,
  payeeWords,
  pinnedTypes,
  retype,
  ruleFor,
  splitEven,
  type Ledger,
  type PayeeRule,
  type Row,
} from "../src";
import { ledgerOf, must, row } from "./helpers";
import { apply, invariants, op, pick, soundBesidesDropped, start } from "./random-ledger";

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

describe("RU. A rule's answer stays when other money comes to hold the row", () => {
  test("RU6 refunding a charge a rule answers, and linking money a rule answers: the rule's category stays on both sides", () => {
    const l0 = withRules(ledgerOf([kalshi("c", -10000), kalshi("b", 3000), row({ id: "dinner", amount: -6000 })]), [rule({ id: "r", categoryId: "rent" })]);
    const refunded = must(applyRefund(l0, "b", "c")).ledger;
    expect(effectiveLabels(refunded, nth(refunded, 0)).categoryId).toBe("rent");
    expect(effectiveLabels(refunded, nth(refunded, 1)).categoryId).toBe("rent");
    expect(check(refunded)).toEqual([]);
    const split = must(splitEven(l0, "dinner", [ME, "alex"])).ledger;
    const linked = must(linkToShares(split, "b", [{ share: { rowId: "dinner", person: "alex" } }])).ledger;
    expect(effectiveLabels(linked, nth(linked, 1))).toMatchObject({ type: "Payback", categoryId: "rent" });
    // A link or a refund never rests on a rule: a payment only a Payback rule made a Payback (as is, from before your
    // start date, a Transfer) and a charge only a Spending rule made Spending (the bank's savings words) become yours
    // as they're linked or refunded, so deleting the rule leaves every link and refund sound.
    const old = row({ id: "zelle", amount: 3000, name: "Kalshi", beforeTab: true });
    const savings = row({ id: "save", amount: -9000, name: "Kalshi", bankDetail: "TRANSFER_OUT_SAVINGS" });
    const held = withRules(ledgerOf([old, savings, kalshi("back", 2000), row({ id: "lunch", amount: -4000 })]), [rule({ id: "p", type: "Payback", accountId: "venmo" }), rule({ id: "s", type: "Spending", accountId: "sapphire" })]);
    expect(effectiveLabels(held, nth(held, 0)).type).toBe("Payback");
    expect(effectiveLabels(held, nth(held, 1)).type).toBe("Spending");
    const lunch = must(splitEven(held, "lunch", [ME, "alex"])).ledger;
    const paid = must(linkToShares(lunch, "zelle", [{ share: { rowId: "lunch", person: "alex" } }])).ledger;
    const both = must(applyRefund(paid, "back", "save")).ledger;
    expect(changedByYou(both, nth(both, 0))).toBe(true);
    expect(changedByYou(both, nth(both, 1))).toBe(true);
    expect(check({ ...both, rules: [] })).toEqual([]);
    // A Transfer rule never turns a refunded charge into a transfer: the refund holds it to Spending.
    const transfer = withRules(refunded, [rule({ id: "t", type: "Transfer", categoryId: "rent" })]);
    expect(effectiveLabels(transfer, nth(transfer, 0))).toMatchObject({ type: "Spending", categoryId: "rent" });
    expect(check(transfer)).toEqual([]);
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
/** One rule per payee and account, and per id, as the write path keeps them. */
function oneEach(rules: readonly RuleIn[]): PayeeRule[] {
  const seen = new Set<string>();
  return rules.map(ruleOf).filter((r) => {
    const keys = [`scope|${r.payee.name}|${r.accountId}`, `id|${r.id}`];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}

/**
 * A random ledger, its rows named after a few payees, with random rules, and random splits, links, refunds, posts and
 * drops made both before the rules and while they answer rows (`after`, kept apart so a test can step through them).
 */
const ruled = fc
  .tuple(start, fc.array(op, { maxLength: 10 }), fc.array(pick(NAMES), { minLength: 10, maxLength: 10 }), fc.array(ruleArb, { maxLength: 4 }), fc.array(op, { maxLength: 10 }))
  .map(([l0, before, names, rules, after]) => {
    const named: Ledger = { ...l0, rows: l0.rows.map((r, i) => ({ ...r, name: names[i % names.length] ?? "Kalshi" })) };
    const withThem = withRules(before.reduce(apply, named), oneEach(rules));
    const ledger = after.reduce(apply, withThem);
    const { rules: _, ...plain } = ledger;
    return { start: withThem, after, ledger, rules: ledger.rules ?? [], plain: plain as Ledger };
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

  test("RU8 2,000 random ledgers: a change never moves what a rule made a row it doesn't label or hold (link, refund) differently; the category never moves", async () => {
    await fc.assert(
      fc.property(ruled, ({ start: l0, after }) => {
        let l = l0;
        for (const o of after) {
          const next = apply(l, o);
          // A change that links money from a payment holds it to a Payback, and one that lets go of the last link or
          // refund on a row lets go of its type: that's the change's own doing (its category stays whatever held it).
          const held = (x: Ledger, id: string) => pinnedTypes(x).get(id);
          for (const row of next.rows) {
            const was = l.rows.find((r) => r.id === row.id);
            // A row the change labeled, or dropped, is the change's own; every other row reads as it did.
            if (!was || was.removed || row.removed || next.labels[row.id] !== l.labels[row.id]) continue;
            const before = effectiveLabels(l, was);
            const now = effectiveLabels(next, row);
            const type = held(l, row.id) === held(next, row.id) ? before.type : now.type;
            expect({ type: now.type, categoryId: now.categoryId }, `${o.k} on ${row.id}`).toEqual({ type, categoryId: before.categoryId });
          }
          l = next;
        }
      }),
      { numRuns: 2_000 },
    );
  });

  test("RU9 2,000 random ledgers with rules keep every money invariant, and change only a row's type and category", async () => {
    await fc.assert(
      fc.property(ruled, fc.nat(), ({ ledger: l, plain: ledger, rules }, which) => {
        invariants(l);
        // Nothing rests on a rule: deleting one, or all of them, leaves every link, refund and pair as sound as it was.
        const gone = rules[which % Math.max(1, rules.length)];
        expect(soundBesidesDropped(withRules(l, rules.filter((r) => r !== gone)))).toEqual(soundBesidesDropped(l));
        expect(soundBesidesDropped(ledger)).toEqual(soundBesidesDropped(l));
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
