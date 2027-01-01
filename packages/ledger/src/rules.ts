import { ADDED_ROW_TYPES } from "./added";
import { nameKey } from "./names";
import type { Cents, Labels, Ledger, Payee, PayeeRule, Row, RowId, RowType } from "./types";

/**
 * Payee rules: "every Kalshi payment is a Transfer". A rule sets a type and/or a category on every payment with one
 * exact payee (on one account, if it names one), where you haven't changed that payment yourself. It's applied when
 * rows are read (`effectiveLabels`), in this order: your own change, then a rule, then the bank's category map, then
 * the row's as-is type. Nothing is written on a row, so a rule made, edited or deleted changes its rows' answers at
 * once, and deleting it puts them back exactly. Pure: the same ledger always gives the same answer.
 */

/**
 * The types a row can have, by which way the money went: the one list the row screen offers, the write path allows
 * and a rule sets. Spending is money out; Income, Payback and Refund are money in (a Refund is picked with its
 * charge); a Transfer either way. A row you added is a purchase or money in (`ADDED_ROW_TYPES`).
 */
export function typesFor(row: { amount: Cents; added?: Row["added"] }): RowType[] {
  const types: RowType[] = row.amount < 0 ? ["Spending", "Transfer"] : ["Income", "Payback", "Refund", "Transfer"];
  return row.added ? types.filter((t) => ADDED_ROW_TYPES.includes(t)) : types;
}

export const typeFits = (type: RowType, row: { amount: Cents; added?: Row["added"] }) => typesFor(row).includes(type);

/** The types a rule can set: every type but a Refund, which is a refund of one charge you pick. */
export const RULE_TYPES: readonly RowType[] = ["Spending", "Income", "Transfer", "Payback"];

/**
 * Who a payment is with, read from the row as Tab already reads it (its name and `party`, from the one name
 * reader): the person a Zelle or Venmo is with, with how and which way the money went; otherwise the merchant, by
 * the row's name. None for a row you added (it's yours, not the bank's).
 */
export function payeeOf(row: Pick<Row, "name" | "party" | "via" | "accountKind" | "amount" | "added">): Payee | null {
  if (row.added) return null;
  const via = row.via === "Zelle" ? "Zelle" : row.accountKind === "venmo" ? "Venmo" : null;
  if (row.party && via) return { name: row.party, via, direction: row.amount < 0 ? "to" : "from" };
  return row.name.trim() ? { name: row.name, via: null, direction: null } : null;
}

/** A payee as rules compare it: exact, case and extra spaces aside. */
export const payeeKey = (p: Payee) => `${p.via ?? ""}|${p.direction ?? ""}|${nameKey(p.name)}`;

/** Two payees are the same one. */
export const samePayee = (a: Payee, b: Payee) => payeeKey(a) === payeeKey(b);

/** A payee in words, the one way every screen names it: "Kalshi", "Zelle to Greenpoint Mgmt", "Venmo from Sam Park". */
export const payeeWords = (p: Payee) => (p.via ? `${p.via} ${p.direction} ${p.name}` : p.name);

/** Two rules that can't both be: the same payee on the same account (or both on any account). */
export const sameRuleScope = (a: Pick<PayeeRule, "payee" | "accountId">, b: Pick<PayeeRule, "payee" | "accountId">) =>
  samePayee(a.payee, b.payee) && a.accountId === b.accountId;

// Lookups are cached on the (immutable) objects they're worked out from, so reading every row stays fast.
const rowPayeeKeys = new WeakMap<object, string | null>();
const rulesByPayee = new WeakMap<readonly PayeeRule[], Map<string, PayeeRule[]>>();

function rowPayeeKey(row: Row): string | null {
  let key = rowPayeeKeys.get(row);
  if (key === undefined) {
    const payee = payeeOf(row);
    key = payee ? payeeKey(payee) : null;
    rowPayeeKeys.set(row, key);
  }
  return key;
}

function byPayee(rules: readonly PayeeRule[]): Map<string, PayeeRule[]> {
  let map = rulesByPayee.get(rules);
  if (!map) {
    map = new Map();
    for (const rule of rules) {
      const key = payeeKey(rule.payee);
      map.set(key, [...(map.get(key) ?? []), rule]);
    }
    rulesByPayee.set(rules, map);
  }
  return map;
}

/**
 * The rule for a row's payee, whether or not it answers the row: the one on the row's own account when there is one,
 * else the one on any account. Deterministic: one rule per payee per account (`sameRuleScope`; the write path
 * refuses a second), and if two ever were, the first by id.
 */
export function ruleFor(rules: readonly PayeeRule[] | undefined, row: Row): PayeeRule | undefined {
  if (!rules || rules.length === 0) return undefined;
  const key = rowPayeeKey(row);
  if (key === null) return undefined;
  const mine = byPayee(rules).get(key);
  if (!mine) return undefined;
  const first = (list: PayeeRule[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
  return first(mine.filter((r) => r.accountId !== null && r.accountId === row.accountId)) ?? first(mine.filter((r) => r.accountId === null));
}

/**
 * What a rule does to a row's labels (`base`, the row's as-is labels): its type where it fits the row's way and any type
 * other money holds the row to (`pinnedTypes`), and its category. Null: nothing.
 */
export function withRule(rule: PayeeRule, row: Row, base: Labels, pinnedType?: RowType): Labels | null {
  const fits = rule.type !== undefined && rule.type !== "Refund" && typeFits(rule.type, row) && (pinnedType === undefined || pinnedType === rule.type);
  const type = fits ? rule.type : undefined;
  if (type === undefined && rule.categoryId === undefined) return null;
  return { ...base, ...(type ? { type } : {}), ...(rule.categoryId !== undefined ? { categoryId: rule.categoryId } : {}) };
}

const pinned = new WeakMap<object, WeakMap<object, WeakMap<object, ReadonlyMap<RowId, RowType>>>>();

/**
 * The type other money holds a row to, whoever made it so: money linked from it is a Payback (only a Payback's money
 * pays shares back), and a charge a refund is of is Spending (only a purchase is refunded): the same rules `check`
 * holds. A rule's type reaches such a row only when it's that type; its category always does. So no write that links
 * a payment or refunds a charge ever changes what a rule made the row, and a rule never pulls a link or a refund out
 * from under it.
 */
export function pinnedTypes(ledger: Pick<Ledger, "rows" | "labels" | "settlements">): ReadonlyMap<RowId, RowType> {
  let byLabels = pinned.get(ledger.rows);
  if (!byLabels) pinned.set(ledger.rows, (byLabels = new WeakMap()));
  let bySettlements = byLabels.get(ledger.labels);
  if (!bySettlements) byLabels.set(ledger.labels, (bySettlements = new WeakMap()));
  let map = bySettlements.get(ledger.settlements);
  if (!map) {
    const types = new Map<RowId, RowType>();
    for (const row of ledger.rows) {
      const l = ledger.labels[row.id];
      if (!row.removed && l?.type === "Refund" && l.refundOf !== undefined) types.set(l.refundOf, "Spending");
    }
    for (const s of ledger.settlements) if (s.kind === "link") types.set(s.paymentRowId, "Payback");
    bySettlements.set(ledger.settlements, (map = types));
  }
  return map;
}
