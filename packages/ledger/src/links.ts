import { purchaseDate, type TimeZone } from "./dates";
import { allRefs, effectiveLabels, findRow, indexLedger, type LedgerIndex, openOn, owedOn, refPerson, retype, sameRef, scanLedger } from "./ledger";
import { isCents } from "./money";
import type { Changed } from "./split";
import {
  fail,
  ok,
  type Cents,
  type Ledger,
  type LocalDate,
  type PersonId,
  type Result,
  type RowId,
  type Settlement,
  type ShareRef,
} from "./types";

/** What's on a payment not yet linked to any share: its "$X left". In a loop over rows, pass one `indexLedger`. */
export function leftOnPayment(ledger: Ledger, paymentRowId: RowId, at: LedgerIndex = scanLedger(ledger)): Cents {
  const row = at.row(paymentRowId);
  if (!row) return 0;
  return row.amount - at.linkedFrom(paymentRowId);
}

/** One piece of a link: which share, and how much of the payment goes to it. */
export interface Pick {
  share: ShareRef;
  /** Leave out to fill the share from what's left, in the order picked. */
  amount?: Cents | undefined;
}

/** Adds `amount` to the settlement of this kind (and payment) on the share, or starts one. */
function addSettlement(ledger: Ledger, s: Settlement): Ledger {
  const same = (x: Settlement) =>
    x.kind === s.kind &&
    sameRef(x.share, s.share) &&
    (x.kind !== "link" || (s.kind === "link" && x.paymentRowId === s.paymentRowId)) &&
    (x.kind !== "cash" || (s.kind === "cash" && x.cashPaymentId === s.cashPaymentId));
  const existing = ledger.settlements.find(same);
  if (!existing) return { ...ledger, settlements: [...ledger.settlements, s] };
  return {
    ...ledger,
    settlements: ledger.settlements.map((x) => (x === existing ? { ...x, amount: x.amount + s.amount } : x)),
  };
}

/**
 * Link money in to chosen shares. Every amount is editable; a pick without
 * one is filled from what's left of the payment, in the order picked, up to
 * what the share has open. Can't save if the links would exceed the payment
 * ("$X over") or a share's open amount. The payment becomes a Payback.
 * Whoever sent the money, each link clears the share it's attached to.
 */
export function linkToShares(ledger: Ledger, paymentRowId: RowId, picks: readonly Pick[]): Result<{ ledger: Ledger; links: Settlement[] }> {
  const payment = findRow(ledger, paymentRowId);
  if (!payment || payment.removed) return fail({ code: "not-found", what: `row ${paymentRowId}` });
  if (payment.amount <= 0) return fail({ code: "not-money-in", rowId: paymentRowId });
  let left = leftOnPayment(ledger, paymentRowId);
  let next = ledger;
  const links: Settlement[] = [];
  for (const pick of picks) {
    if (owedOn(ledger, pick.share) <= 0) return fail({ code: "not-owed", share: pick.share });
    const open = openOn(next, pick.share);
    const amount = pick.amount ?? Math.max(0, Math.min(open, left));
    if (!isCents(amount) || amount < 0) return fail({ code: "not-cents", value: amount });
    if (amount > open) return fail({ code: "share-over", share: pick.share, over: amount - open });
    left -= amount;
    if (amount === 0) continue;
    const link: Settlement = { kind: "link", paymentRowId, share: pick.share, amount };
    links.push(link);
    next = addSettlement(next, link);
  }
  if (left < 0) return fail({ code: "payment-over", over: -left });
  const labels = effectiveLabels(next, payment);
  if (links.length > 0 && labels.type !== "Payback") {
    next = { ...next, labels: { ...next.labels, [paymentRowId]: retype(labels, "Payback") } };
  }
  return ok({ ledger: next, links });
}

/** The day a share dates from: its row's purchase day, or a starting balance's day. */
function refDate(ledger: Ledger, ref: ShareRef, tz: TimeZone, at: LedgerIndex): LocalDate {
  if ("startingBalanceId" in ref) return ledger.startingBalances.find((b) => b.id === ref.startingBalanceId)?.date ?? "";
  const row = at.row(ref.rowId);
  return row ? purchaseDate(row, tz) : "";
}

/**
 * A person's shares that still have something open, oldest first (ties keep ledger order). Every lookup goes through
 * one index (`indexLedger`), so it grows with the ledger, not with its square: pass the one you have.
 */
export function openSharesOf(ledger: Ledger, person: PersonId, tz: TimeZone, at: LedgerIndex = indexLedger(ledger)): ShareRef[] {
  return allRefs(ledger)
    .filter((ref) => refPerson(ledger, ref) === person && openOn(ledger, ref, at) > 0)
    .map((ref, i) => ({ ref, i, date: refDate(ledger, ref, tz, at) }))
    .sort((a, b) => (a.date === b.date ? a.i - b.i : a.date < b.date ? -1 : 1))
    .map((x) => x.ref);
}

/**
 * Link money in to a person: applied to their oldest open shares first,
 * up to `amount` (default: all that's left on the payment). Returns each piece.
 */
export function linkToPerson(
  ledger: Ledger,
  paymentRowId: RowId,
  person: PersonId,
  tz: TimeZone,
  amount?: Cents,
): Result<{ ledger: Ledger; links: Settlement[] }> {
  const payment = findRow(ledger, paymentRowId);
  if (!payment || payment.removed) return fail({ code: "not-found", what: `row ${paymentRowId}` });
  if (payment.amount <= 0) return fail({ code: "not-money-in", rowId: paymentRowId });
  const left = leftOnPayment(ledger, paymentRowId);
  const budget = amount ?? left;
  if (!isCents(budget) || budget < 0) return fail({ code: "not-cents", value: budget });
  if (budget > left) return fail({ code: "payment-over", over: budget - left });
  let rest = budget;
  const picks: Pick[] = [];
  for (const share of openSharesOf(ledger, person, tz)) {
    if (rest === 0) break;
    const piece = Math.min(rest, openOn(ledger, share));
    picks.push({ share, amount: piece });
    rest -= piece;
  }
  return linkToShares(ledger, paymentRowId, picks);
}

/** Settle a share without a payment: paid in cash, or on you. Default: all that's open. */
function settleWithout(ledger: Ledger, kind: "cash" | "onMe", share: ShareRef, amount?: Cents): Result<Ledger> {
  if (owedOn(ledger, share) <= 0) return fail({ code: "not-owed", share });
  const open = openOn(ledger, share);
  const value = amount ?? open;
  if (!isCents(value) || value <= 0) return fail({ code: "not-cents", value });
  if (value > open) return fail({ code: "share-over", share, over: value - open });
  return ok(addSettlement(ledger, { kind, share, amount: value }));
}

/** Mark a share "Paid in cash": settled, no row to link. */
export function paidInCash(ledger: Ledger, share: ShareRef, amount?: Cents): Result<Ledger> {
  return settleWithout(ledger, "cash", share, amount);
}

/**
 * "On me": they don't owe it; it becomes your spend, in the row's category.
 * Only for a row's share: a starting balance has no purchase to count it in
 * (change the starting balance instead).
 */
export function onMe(ledger: Ledger, share: ShareRef, amount?: Cents): Result<Ledger> {
  if ("startingBalanceId" in share) return fail({ code: "starting-balance-not-on-me" });
  return settleWithout(ledger, "onMe", share, amount);
}

/** The payback of `paymentRowId` made this share (`Share.madeBy`): recorded on the share, never guessed. */
export function madeShare(ledger: Ledger, paymentRowId: RowId, share: ShareRef): boolean {
  if (!("rowId" in share)) return false;
  return !!ledger.labels[share.rowId]?.shares.some((s) => s.person === share.person && s.madeBy === paymentRowId);
}

/**
 * A share's `madeBy` means "this payment's link made this share": once that link is gone however it went (unlinked
 * with "Just unlink", a new type or a refund that took the payment's links off, a smaller share letting it go), the share
 * is simply theirs and the mark goes. One definition for every path, so unlinking a later link never asks again.
 */
export function withoutStaleMarks(ledger: Ledger): Ledger {
  const linked = new Set(ledger.settlements.flatMap((s) => (s.kind === "link" && "rowId" in s.share ? [`${s.paymentRowId}|${s.share.rowId}|${s.share.person}`] : [])));
  let labels: Ledger["labels"] | null = null;
  for (const [rowId, l] of Object.entries(ledger.labels)) {
    if (!l.shares.some((x) => x.madeBy && !linked.has(`${x.madeBy}|${rowId}|${x.person}`))) continue;
    const shares = l.shares.map((x) => {
      if (!x.madeBy || linked.has(`${x.madeBy}|${rowId}|${x.person}`)) return x;
      const { madeBy: _, ...plain } = x;
      return plain;
    });
    labels = { ...(labels ?? ledger.labels), [rowId]: { ...l, shares } };
  }
  return labels ? { ...ledger, labels } : ledger;
}

/**
 * Remove a link. Balances return exactly to what they were before it. A share the payment made (`madeBy`) stays, and
 * is now simply theirs: you said they were in it ("Just unlink"), so the mark goes. To take that share off too, `takeBack`.
 */
export function unlink(ledger: Ledger, paymentRowId: RowId, share: ShareRef): Ledger {
  const settlements = ledger.settlements.filter((s) => !(s.kind === "link" && s.paymentRowId === paymentRowId && sameRef(s.share, share)));
  return withoutStaleMarks({ ...ledger, settlements });
}

/** Undo "Paid in cash" or "On me" on a share. */
export function unsettle(ledger: Ledger, kind: "cash" | "onMe", share: ShareRef): Ledger {
  // A piece of a payment another way is that payment's (`paidAnotherWay`, removed or edited as one): only a mark of its own comes off.
  const mine = (s: Settlement) => s.kind === kind && sameRef(s.share, share) && !(s.kind === "cash" && s.cashPaymentId !== undefined);
  return { ...ledger, settlements: ledger.settlements.filter((s) => !mine(s)) };
}

/**
 * The rest of a payback ("$X left") counts as Income, or goes back to
 * waiting to be linked. Only that rest moves; its links are untouched.
 */
export function setRestIsIncome(ledger: Ledger, paymentRowId: RowId, restIsIncome: boolean): Result<Ledger> {
  const row = findRow(ledger, paymentRowId);
  if (!row) return fail({ code: "not-found", what: `row ${paymentRowId}` });
  if (row.amount <= 0) return fail({ code: "not-money-in", rowId: paymentRowId });
  const labels = { ...retype(effectiveLabels(ledger, row), "Payback"), restIsIncome };
  return ok({ ...ledger, labels: { ...ledger.labels, [paymentRowId]: labels } });
}

/**
 * Money in that's "not a payback": it becomes Income and never touches
 * balances. Any links it had come loose and are returned.
 */
export function notPayback(ledger: Ledger, paymentRowId: RowId): Result<Changed> {
  const row = findRow(ledger, paymentRowId);
  if (!row) return fail({ code: "not-found", what: `row ${paymentRowId}` });
  if (row.amount <= 0) return fail({ code: "not-money-in", rowId: paymentRowId });
  const isLink = (s: Settlement) => s.kind === "link" && s.paymentRowId === paymentRowId;
  const labels = retype(effectiveLabels(ledger, row), "Income");
  return ok({
    ledger: {
      ...ledger,
      labels: { ...ledger.labels, [paymentRowId]: labels },
      settlements: ledger.settlements.filter((s) => !isLink(s)),
    },
    loose: ledger.settlements.filter(isLink),
  });
}

/** Paybacks with "$X left" still waiting to be linked (the "$X left" filter). */
export function withMoneyLeft(ledger: Ledger): { rowId: RowId; left: Cents }[] {
  const at = indexLedger(ledger);
  return ledger.rows.flatMap((row) => {
    const labels = effectiveLabels(ledger, row);
    if (row.removed || labels.type !== "Payback" || labels.restIsIncome) return [];
    const left = leftOnPayment(ledger, row.id, at);
    return left > 0 ? [{ rowId: row.id, left }] : [];
  });
}

/**
 * Paid back another way (cash, a Zelle Tab doesn't see, anything off your
 * accounts): one payment of `amount` from `person`, spread over their open
 * shares oldest first, or over the shares you pick, in the order picked.
 * Each piece is a cash settlement tagged `cashPaymentId`, so the pieces read
 * as one payment and change together. Recording it again under the same id
 * (an edit) replaces its pieces. It can't cover more than those shares have
 * open ("paid-over"): a payment for nothing owed is income, not a payback.
 */
export function paidAnotherWay(
  ledger: Ledger,
  cashPaymentId: string,
  person: PersonId,
  amount: Cents,
  tz: TimeZone,
  shares?: readonly ShareRef[],
): Result<{ ledger: Ledger; pieces: Settlement[] }> {
  if (!isCents(amount) || amount <= 0) return fail({ code: "not-cents", value: amount });
  const mine = (s: Settlement) => s.kind === "cash" && s.cashPaymentId === cashPaymentId;
  let next: Ledger = { ...ledger, settlements: ledger.settlements.filter((s) => !mine(s)) };
  const targets = shares ?? openSharesOf(next, person, tz);
  let rest = amount;
  const pieces: Settlement[] = [];
  for (const share of targets) {
    if (refPerson(next, share) !== person) return fail({ code: "not-owed", share });
    if (pieces.some((p) => sameRef(p.share, share))) continue;
    const open = openOn(next, share);
    if (open <= 0) {
      if (shares) return fail({ code: "not-owed", share });
      continue;
    }
    if (rest === 0) break;
    const piece = Math.min(rest, open);
    const s: Settlement = { kind: "cash", share, amount: piece, cashPaymentId };
    pieces.push(s);
    next = addSettlement(next, s);
    rest -= piece;
  }
  if (rest > 0) return fail({ code: "paid-over", over: rest, picked: shares !== undefined });
  return ok({ ledger: next, pieces });
}
