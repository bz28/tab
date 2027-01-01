import { effectiveLabels, findRow, reapplyRefunds, trimSettlements } from "./ledger";
import { evenParts, isCents, sum } from "./money";
import { fail, ME, ok, type Cents, type Ledger, type PersonId, type Result, type RowId, type Settlement, type Share, type SplitMode } from "./types";

/** A changed ledger, plus any settlements that came loose and wait for you to relink them. */
export interface Changed {
  ledger: Ledger;
  loose: Settlement[];
}

function checkPeople(people: readonly PersonId[]): Result<true> {
  if (people.length === 0) return fail({ code: "no-people" });
  const seen = new Set<PersonId>();
  for (const p of people) {
    if (seen.has(p)) return fail({ code: "duplicate-person", person: p });
    seen.add(p);
  }
  return ok(true);
}

/** `amount` split evenly among `people`, to the cent; leftover cents go to the first people listed. */
export function evenShares(amount: number, people: readonly PersonId[]): Result<Share[]> {
  const checked = checkPeople(people);
  if (!checked.ok) return checked;
  const parts = evenParts(amount, people.length);
  return ok(people.map((person, i) => ({ person, amount: parts[i] ?? 0 })));
}

/** Custom amounts: whole cents with the row's sign, one per person, adding up exactly to the row. */
export function customShares(amount: number, shares: readonly Share[]): Result<Share[]> {
  const checked = checkPeople(shares.map((s) => s.person));
  if (!checked.ok) return checked;
  for (const s of shares) {
    if (!isCents(s.amount)) return fail({ code: "not-cents", value: s.amount });
    // A share is part of the row, so it has the row's sign (or is $0).
    if (s.amount * amount < 0) return fail({ code: "wrong-sign", person: s.person });
  }
  const left = leftToPlace(amount, shares);
  if (left !== 0) return fail({ code: "custom-gap", gap: amount - sum(shares.map((s) => s.amount)), short: left > 0 });
  return ok(shares.map((s) => ({ ...s })));
}

/** Replaces a row's shares (keeping its other labels, and what made each person's share), re-shrinks its refunds, and loosens what no longer fits. */
function withShares(ledger: Ledger, rowId: RowId, mode: "even" | "custom", shares: Share[]): Result<Changed> {
  const row = findRow(ledger, rowId);
  if (!row) return fail({ code: "not-found", what: `row ${rowId}` });
  const current = effectiveLabels(ledger, row);
  // A refund of a charge is split like that charge (reapplyRefunds); change the charge's split instead.
  if (current.refundOf !== undefined) return fail({ code: "refund-follows-charge", rowId: current.refundOf });
  // What made each person's share (a payback's `madeBy`) stays with them while they're on the row.
  const madeBy = new Map(current.shares.flatMap((s) => (s.madeBy ? [[s.person, s.madeBy] as const] : [])));
  const kept = shares.map((s): Share => {
    const by = s.madeBy ?? madeBy.get(s.person);
    return by ? { ...s, madeBy: by } : s;
  });
  const labels = { ...current, mode, shares: kept };
  delete labels.toConfirm;
  const next = reapplyRefunds({ ...ledger, labels: { ...ledger.labels, [rowId]: labels } }, rowId);
  return ok(trimSettlements(next, [rowId]));
}

function rowAmount(ledger: Ledger, rowId: RowId): Result<number> {
  const row = findRow(ledger, rowId);
  return row ? ok(row.amount) : fail({ code: "not-found", what: `row ${rowId}` });
}

/** Split a row evenly among `people` (include `ME` for your own share). */
export function splitEven(ledger: Ledger, rowId: RowId, people: readonly PersonId[]): Result<Changed> {
  const amount = rowAmount(ledger, rowId);
  if (!amount.ok) return amount;
  const shares = evenShares(amount.value, people);
  return shares.ok ? withShares(ledger, rowId, "even", shares.value) : shares;
}

/** Split a row by custom amounts. Can't save unless they add up to the row; the error carries the gap. */
export function splitCustom(ledger: Ledger, rowId: RowId, shares: readonly Share[]): Result<Changed> {
  const amount = rowAmount(ledger, rowId);
  if (!amount.ok) return amount;
  const checked = customShares(amount.value, shares);
  return checked.ok ? withShares(ledger, rowId, "custom", checked.value) : checked;
}

/** The whole row is yours. */
export function justMe(ledger: Ledger, rowId: RowId): Result<Changed> {
  return splitEven(ledger, rowId, [ME]);
}

/** Bought entirely for someone else (or several): your share is $0. */
export function notMine(ledger: Ledger, rowId: RowId, people: readonly PersonId[]): Result<Changed> {
  if (people.includes(ME)) return fail({ code: "duplicate-person", person: ME });
  return splitEven(ledger, rowId, people);
}

/**
 * Add someone to a row's split. An even split re-splits among everyone, to
 * the cent. A custom split gets a $0 share for them, to fill in by hand.
 */
export function addPerson(ledger: Ledger, rowId: RowId, person: PersonId): Result<Changed> {
  const row = findRow(ledger, rowId);
  if (!row) return fail({ code: "not-found", what: `row ${rowId}` });
  const labels = effectiveLabels(ledger, row);
  if (labels.shares.some((s) => s.person === person)) return fail({ code: "same-person-twice", person });
  if (labels.mode === "even") return splitEven(ledger, rowId, [...labels.shares.map((s) => s.person), person]);
  return withShares(ledger, rowId, "custom", [...labels.shares, { person, amount: 0 }]);
}

/**
 * `removed` cents spread evenly over `shares`, to the cent and exactly: the
 * cents that don't divide go to you first (you paid the row), then to the
 * people listed first. Ben's rule for taking someone out of a split.
 */
export function spreadEvenly(shares: readonly Share[], removed: Cents): Share[] {
  // You first, then everyone else in the order listed.
  const order = [...shares.keys()].filter((i) => shares[i]?.person === ME).concat([...shares.keys()].filter((i) => shares[i]?.person !== ME));
  const parts = evenParts(removed, shares.length);
  const extra = new Map(order.map((at, i) => [at, parts[i] ?? 0]));
  return shares.map((s, i) => ({ ...s, amount: s.amount + (extra.get(i) ?? 0) }));
}

/**
 * Custom amounts where you take whatever is left: everyone else's share as
 * given, yours the rest of the row, so they always add up to it (rule 4).
 * Yours can come out below $0 (the others are more than the row): the
 * split then can't be saved, and `customShares` says by how much.
 */
export function restOnMe(amount: Cents, others: readonly Share[]): Share[] {
  const rest = others.filter((s) => s.person !== ME);
  return [{ person: ME, amount: amount - sum(rest.map((s) => s.amount)) }, ...rest.map((s) => ({ ...s }))];
}

/**
 * What a custom split still has to place: the row less its shares, counted
 * the row's way (as whole cents of what it cost). Above $0 some is left to
 * place; below, the shares are over the row by that much; $0, they add up.
 * The one measure of the gap: the Split sheet, the review card and
 * `customShares`' refusal all read it.
 */
export function leftToPlace(amount: Cents, shares: readonly Share[]): Cents {
  const gap = amount - sum(shares.map((s) => s.amount));
  return amount < 0 ? 0 - gap : gap; // 0 - gap, never -0
}

/**
 * The shares a split has once `person` comes out: an even split re-splits
 * among everyone left; a custom one spreads their share evenly over everyone
 * left, you included, the odd cent on you (`spreadEvenly`). The one rule for
 * taking someone out: `removePerson` saves exactly this, and the Split sheet
 * shows it before you save.
 */
export function sharesWithout(amount: Cents, mode: SplitMode, shares: readonly Share[], person: PersonId): Result<Share[]> {
  const removed = shares.find((s) => s.person === person);
  if (!removed) return fail({ code: "not-found", what: `share for ${person}` });
  const rest = shares.filter((s) => s.person !== person);
  if (rest.length === 0) return fail({ code: "last-person" });
  return mode === "even" ? evenShares(amount, rest.map((s) => s.person)) : ok(spreadEvenly(rest, removed.amount));
}

/**
 * Remove someone from a row's split (`sharesWithout`). Anything that had
 * settled their share comes loose and is returned.
 */
export function removePerson(ledger: Ledger, rowId: RowId, person: PersonId): Result<Changed> {
  const row = findRow(ledger, rowId);
  if (!row) return fail({ code: "not-found", what: `row ${rowId}` });
  const labels = effectiveLabels(ledger, row);
  const shares = sharesWithout(row.amount, labels.mode, labels.shares, person);
  return shares.ok ? withShares(ledger, rowId, labels.mode, shares.value) : shares;
}
