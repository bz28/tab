/**
 * The one write path, as pure functions: plan a change, check every rule on
 * the result, and turn it into patches (before and after, exactly). Undo
 * writes an entry's befores back, and is checked the same way. The server
 * runs these inside one database transaction and writes the patches with a
 * history row; nothing else writes labels.
 */
import { check, effectiveLabels, indexLedger, nameKey, sameName, type Instant, type RowId } from "@tab/ledger";

import { plan, turnsAround, turnWaiting, withTies, type Change, type PlanContext, type Planned } from "./changes";
import { waitsForPosted } from "./pair-check";
import { letGo, looseSaid } from "./plan-parts";
import { ruleProblems } from "./rules";
import { deepEqual, diff, keepApart, withoutLandedUnderLabels, readSlot, rowsOfSlot, settlementKey, sortSettlements, writeSlot, type Loose, type Patch, type TabState } from "./state";
import { bankWords, problemWords } from "./words";

/** What a change did, in words and in patches. */
export interface Entry {
  what: string;
  before: string;
  after: string;
  /** An undo's own: what putting the change back let go of, in words, kept apart from the change's words. */
  letGo?: string;
  /** It undid a change (shown "Undid: …"); a redo, the undo of an undo, doesn't. Never read out of `what`. */
  undid?: boolean;
  entityId: string;
  rowId?: string;
  patches: Patch[];
}

export type Outcome =
  | { ok: true; state: TabState; entry: Entry | null; loose: Loose[] }
  | { ok: false; error: string };

/** A broken rule outside the money math: `key` says exactly what it's about (ids, never names), `words` what to tell you. */
export interface Invalid {
  key: string;
  words: string;
}

/**
 * What must hold besides the money math: everything a label points at is
 * still there, and a pair still hides its money exactly once (rule 5: both
 * rows still there, from your accounts and not dropped by the bank, the hidden row a Transfer,
 * and so is the counted one when the money went between your accounts; and
 * each row in one pair at most).
 */
export function invalid(state: TabState): Invalid[] {
  const problems: Invalid[] = [];
  const ids = new Set(state.categories.map((c) => c.id));
  for (const c of state.categories) {
    if (c.mergedInto) {
      // A merged category is out of every list, so where it sat doesn't matter.
      if (!ids.has(c.mergedInto)) problems.push({ key: `merged-into-gone:${c.id}`, words: `${c.name} is merged into a category that's gone` });
      continue;
    }
    if (c.parentId) {
      const parent = state.categories.find((p) => p.id === c.parentId);
      if (!parent || parent.mergedInto) problems.push({ key: `parent-gone:${c.id}`, words: `${c.name}'s parent is gone` });
      else if (parent.parentId) problems.push({ key: `nested-twice:${c.id}`, words: "Categories nest one level deep" });
      // A live category under an archived one would be in neither list (the picker, Categories) to find.
      else if (!c.archived && parent.archived) {
        problems.push({ key: `live-under-archived:${c.id}`, words: `${c.name} sits under ${parent.name}: archive both, or bring both back` });
      }
    }
  }
  for (const row of state.ledger.rows) {
    const id = effectiveLabels(state.ledger, row).categoryId;
    if (id && !ids.has(id)) problems.push({ key: `row-category-gone:${row.id}`, words: `${row.name} uses a category that's gone` });
    // Where it landed, kept for a row you never labeled (`landed`): only ever on a row without labels, in a category that's here.
    const kept = state.landed[row.id];
    if (row.id in state.landed && state.ledger.labels[row.id] !== undefined) problems.push({ key: `landed-under-labels:${row.id}`, words: `${row.name} keeps a category under labels of its own` });
    else if (kept && !ids.has(kept)) problems.push({ key: `landed-category-gone:${row.id}`, words: `${row.name} uses a category that's gone` });
  }
  // New rows land where the bank map says, so it only ever points at a category in the picker: never one archived or merged away.
  const byId = new Map(state.categories.map((c) => [c.id, c]));
  for (const [name, id] of Object.entries(state.bankMap)) {
    const target = id ? byId.get(id) : undefined;
    if (id && (!target || target.mergedInto)) problems.push({ key: `bank-category-gone:${name}`, words: "A bank category points at a category that's gone" });
    else if (target?.archived) {
      problems.push({ key: `bank-category-archived:${name}`, words: `The bank's ${bankWords(name)} lands in ${target.name}, which would be archived: move it to another category first` });
    }
  }
  problems.push(...ruleProblems(state));
  const people = new Set(state.ledger.people.map((p) => p.id));
  for (const b of state.ledger.startingBalances) {
    if (!people.has(b.person)) problems.push({ key: `balance-person-gone:${b.id}`, words: "A starting balance belongs to someone who's gone" });
  }
  // A name someone goes by as a sender is one person's, someone who's here, and never another person's own name
  // (one person per name: `ownName` clears it going forward; this catches every other way, Undo included).
  for (const n of state.ledger.senderNames ?? []) {
    const key = nameKey(n.name);
    if (!people.has(n.person)) problems.push({ key: `name-person-gone:${key}`, words: "A name someone goes by belongs to someone who's gone" });
    const owner = state.ledger.people.find((p) => p.id !== n.person && sameName(p.name, n.name));
    const was = state.ledger.people.find((p) => p.id === n.person);
    if (owner) problems.push({ key: `name-is-own:${key}`, words: `${owner.name} is someone of yours now, so payments from that name can't go back to ${was?.name ?? "someone else"}` });
  }
  const cashPayments = new Map(state.cashPayments.map((c) => [c.id, c]));
  for (const c of state.cashPayments) {
    if (!people.has(c.person)) problems.push({ key: `cash-person-gone:${c.id}`, words: "A payment another way belongs to someone who's gone" });
  }
  for (const s of state.ledger.settlements) {
    if (s.kind !== "cash" || !s.cashPaymentId) continue;
    const payment = cashPayments.get(s.cashPaymentId);
    const share = s.share;
    const person = "rowId" in share ? share.person : state.ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.person;
    if (!payment) problems.push({ key: `cash-payment-gone:${s.cashPaymentId}`, words: "Paid in cash points at a payment that's gone" });
    else if (person !== payment.person) problems.push({ key: `cash-payment-other-person:${s.cashPaymentId}`, words: "A payment another way can only cover its own person's shares" });
  }
  // Everything you decided sits on a row that's here. A row leaves the state when the bank sends its next version
  // (the sync carries what's on it across first) or when a payment you added is changed, deleted or its Add undone
  // (the change takes what's on it along). An Undo puts back only its own slots (`undoProblem` keeps it off a version
  // that's gone for good), so a split, link, note or mark made since would be left on nothing: refused, newer first.
  const here = new Set(state.ledger.rows.map((r) => r.id));
  const onGone = (rowId: RowId) => problems.push({ key: `on-gone-row:${rowId}`, words: "Something was done to that payment since (a split, a link, a note): undo that first" });
  for (const rowId of [...Object.keys(state.ledger.labels), ...Object.keys(state.reviewed), ...Object.keys(state.notes), ...Object.keys(state.loose), ...Object.keys(state.pairedOver)]) {
    if (!here.has(rowId)) onGone(rowId);
  }
  for (const s of state.ledger.settlements) {
    if ("rowId" in s.share && !here.has(s.share.rowId)) onGone(s.share.rowId);
    if (s.kind === "link" && !here.has(s.paymentRowId)) onGone(s.paymentRowId);
  }
  // A row is in one pair at most: hidden once, or counted once, never both.
  const uses = counts([...Object.keys(state.pairs), ...Object.values(state.pairs)]);
  for (const [rowId, n] of uses) {
    if (n > 1) problems.push({ key: `pair-row-twice:${rowId}`, words: "One of those rows is paired already: unpair it first" });
  }
  // Rows by id, built once: every change runs this twice, over every pair.
  const at = indexLedger(state.ledger);
  for (const [hiddenId, countedId] of Object.entries(state.pairs)) {
    const hidden = at.row(hiddenId);
    const counted = at.row(countedId);
    // A pair may wait on a pending row the bank dropped (`waitsForPosted`: a pair you made, kept for its posted row, and
    // answered with Keep paired or Not the same money, each undoable); any other dropped or missing side is a problem.
    // A pair waiting on its dropped counted side, with the side still here hidden behind it, counts the money nowhere:
    // the sync turns it around (`turnPair`), so no change may leave one it could turn (an Undo of the turn included).
    if (hidden && counted && counted.removed && !hidden.removed && waitsForPosted(hidden, counted) && turnsAround(state, hiddenId)) {
      problems.push({ key: `pair-counts-nowhere:${hiddenId}`, words: `${hidden.name} would count the money nowhere: pick Not the same money to unpair it` });
      continue;
    }
    if (!hidden || !counted || ((hidden.removed || counted.removed) && !waitsForPosted(hidden, counted))) {
      problems.push({ key: `pair-row-gone:${hiddenId}`, words: "A pair points at a row the bank dropped: unpair it first" });
      continue;
    }
    // The same money in two places is two of your accounts' rows: a row you added is on none, and counts in no spend.
    if (hidden.added || counted.added) {
      problems.push({ key: `pair-added-row:${hiddenId}`, words: "A payment you added is never the same money as a bank row" });
      continue;
    }
    const isTransfer = (row: typeof hidden) => effectiveLabels(state.ledger, row).type === "Transfer";
    if (!isTransfer(hidden) || (hidden.amount * counted.amount < 0 && !isTransfer(counted))) {
      problems.push({ key: `pair-counts:${hiddenId}`, words: `${hidden.name} is paired as the same money as ${counted.name}: unpair it first` });
    }
  }
  return problems;
}

/** How many times each key appears. */
function counts(keys: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

/** The first item whose key appears more often after than before: a problem the change added. */
function addedOne<T>(before: T[], after: T[], key: (t: T) => string): T | undefined {
  const had = counts(before.map(key));
  const seen = new Map<string, number>();
  return after.find((t) => {
    const k = key(t);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n > (had.get(k) ?? 0);
  });
}

/**
 * Settlements made by this change get a time (in order, a millisecond apart),
 * so newest-first stays exact; and labels are written one way only (a false
 * flag is the same as none), so what's stored reads back exactly.
 */
function stamp(state: TabState, at: Instant): TabState {
  const labels = Object.fromEntries(
    Object.entries(state.ledger.labels).map(([id, l]) => {
      const tidy = { ...l };
      if (!tidy.restIsIncome) delete tidy.restIsIncome;
      if (!tidy.toConfirm) delete tidy.toConfirm;
      if (tidy.refundOf === undefined) delete tidy.refundOf;
      return [id, tidy];
    }),
  );
  const settledAt: Record<string, Instant> = {};
  let i = 0;
  const base = Date.parse(at);
  for (const s of state.ledger.settlements) {
    const key = settlementKey(s);
    settledAt[key] = state.settledAt[key] ?? new Date(base + i++).toISOString();
  }
  return { ...state, settledAt, ledger: { ...state.ledger, labels, settlements: sortSettlements(state.ledger.settlements, settledAt) } };
}

/**
 * The checks every change and undo must pass before anything is written: it
 * may not add a problem (counted: a second copy of one
 * already there is added too). One already there (the bank dropped a payment that
 * had links) is flagged elsewhere and doesn't block every other change.
 */
function refusal(before: TabState, next: TabState): string | null {
  const added = addedOne(invalid(before), invalid(next), (p) => p.key);
  if (added) return added.words;
  // A ledger problem names exactly what it's about; two links from one dropped payment are two of the same, so count them.
  const broken = addedOne(check(before.ledger), check(next.ledger), (p) => JSON.stringify(p));
  return broken ? problemWords(broken, before) : null;
}

export interface ApplyContext extends PlanContext {
  at: Instant;
}

/**
 * A payment another way exists only while it covers something: once its last piece comes off (the share
 * shrank, or was unsettled), it goes too, in the same change, so no empty payment is left in a person's history.
 */
export function withoutEmptyCashPayments(state: TabState): TabState {
  const used = new Set(state.ledger.settlements.flatMap((s) => (s.kind === "cash" && s.cashPaymentId ? [s.cashPaymentId] : [])));
  return state.cashPayments.every((c) => used.has(c.id)) ? state : { ...state, cashPayments: state.cashPayments.filter((c) => used.has(c.id)) };
}

/** The changes whose plans read ties (`review`, `pickTie`): a batch works ties out again before planning one, so it never reads them stale. */
const READS_TIES: ReadonlySet<Change["kind"]> = new Set(["review", "pickTie"]);

/** A unit planned: the state after all its changes (not yet stamped or checked), and its one entry's words. */
type PlannedUnit = Omit<Planned, "next"> & { next: TabState };

/**
 * One unit's changes planned in turn, each on the state the one before left: what one history entry records.
 * A single change is planned exactly as `plan` plans it. `tiesFresh` says whether `state.ties` is what the
 * pairing rules find on `state`; a change that reads ties gets them worked out again when it isn't.
 */
function planUnit(state: TabState, unit: readonly Change[], ctx: PlanContext, tiesFresh: boolean): PlannedUnit | string {
  let current = state;
  let fresh = tiesFresh;
  const plans: Planned[] = [];
  for (const change of unit) {
    if (!fresh && READS_TIES.has(change.kind)) current = withTies(current);
    const planned = plan(current, change, ctx);
    if (typeof planned === "string") return planned;
    // What no longer fits lets go, by the one definition every change and Undo share, and the history says so by name.
    const gone = letGo(current, planned.next);
    // A row you labeled counts by its labels: nothing stays kept under them (`withoutLandedUnderLabels`).
    const next = withoutLandedUnderLabels(withoutEmptyCashPayments(gone.state));
    const loose = [...planned.loose, ...gone.loose];
    current = next;
    fresh = false;
    const said = looseSaid(next, loose);
    // Gone ("none") with something loose: the history says what came loose in its place.
    plans.push({ ...planned, next, loose, after: planned.after === "none" && said ? said.slice(2) : planned.after + said });
  }
  const [first] = plans;
  if (!first) return "There's nothing to save";
  if (plans.length === 1) return { ...first, next: current };
  const join = (words: string[]) => words.join(" · ");
  return {
    next: current,
    what: join(plans.map((p) => p.what)),
    before: join(plans.map((p) => p.before)),
    after: join(plans.map((p) => p.after)),
    entityId: first.entityId,
    ...(first.rowId ? { rowId: first.rowId } : {}),
    loose: plans.flatMap((p) => p.loose),
  };
}

/** The one write path. Every change goes through here; one that changes nothing writes no history. */
export function applyChange(state: TabState, change: Change, ctx: ApplyContext): Outcome {
  return applyUnit(state, [change], ctx);
}

/**
 * Several changes as one: planned in turn, checked once on the result, and one entry (a To review card's
 * answer and its category). All of it is saved, or none of it: a refused change refuses the unit.
 */
export function applyUnit(state: TabState, unit: readonly Change[], ctx: ApplyContext): Outcome {
  const planned = planUnit(state, unit, ctx, true);
  if (typeof planned === "string") return { ok: false, error: planned };
  // Ties are derived (never a patch): recomputed from scratch on the result, so no change can leave one stale.
  const next = stamp(withTies(planned.next), ctx.at);
  const patches = diff(state, next);
  if (patches.length === 0) return { ok: true, state, entry: null, loose: [] };
  const problem = refusal(state, next);
  if (problem) return { ok: false, error: problem };
  const { what, before, after, entityId, rowId } = planned;
  return { ok: true, state: next, entry: { what, before, after, entityId, ...(rowId ? { rowId } : {}), patches }, loose: planned.loose };
}

/** The changes the bank sync makes in bulk (labels moving to a row's next version, pairs made and taken apart). None of their plans reads ties. */
export type SyncChange = Extract<Change, { kind: "carryOver" | "pairTransfer" | "unpair" | "turnPair" }>;

/** What a batch did: each unit's own entry (or why it was refused), and the state after all of them. */
export interface BatchOutcome {
  state: TabState;
  /** One per unit that changed something, in order, each with its own time; `kind` is its first change's, `index` its place in the batch. */
  entries: (Entry & { at: Instant; kind: Change["kind"]; index: number })[];
  refused: { unit: readonly Change[]; index: number; error: string }[];
  loose: Loose[];
}

/**
 * Many units through the one write path at once: the sync's changes (a unit
 * each) and a To review Confirm (a unit per card). Each unit is planned on the
 * state the ones before it left and gets its own entry, its own patches and
 * its own time (a millisecond apart), exactly as applying them one after
 * another with `applyUnit` would, so history and undo treat each on its own.
 * Only the checks over the whole state (ties, the rules, the money math) run
 * once, on the result: the batch may not add a problem, the same rule one
 * change meets. A pairing run of 150 pairs over 3,000 rows is then one pass
 * over the rows, not 150. If the result would add a problem, each unit is
 * checked on its own, as `applyUnit` does, so the bad one is refused and the
 * rest still go through.
 */
export function applyUnits(state: TabState, units: readonly (readonly Change[])[], ctx: ApplyContext): BatchOutcome {
  const base = Date.parse(ctx.at);
  // Every unit and every settlement it makes gets its own millisecond, in order.
  let tick = 0;
  const nextAt = (s: TabState, next: TabState) => {
    const at = new Date(base + tick).toISOString();
    tick += 1 + Object.keys(next.settledAt).filter((k) => !(k in s.settledAt)).length;
    return at;
  };
  const together = (): BatchOutcome | null => {
    let current = state;
    // The loaded state's ties are the rules' own; after a unit changes something they may not be.
    let tiesFresh = true;
    const out: BatchOutcome = { state, entries: [], refused: [], loose: [] };
    for (const [index, unit] of units.entries()) {
      const at = new Date(base + tick).toISOString();
      const planned = planUnit(current, unit, ctx, tiesFresh);
      if (typeof planned === "string") {
        out.refused.push({ unit, index, error: planned });
        continue;
      }
      const next = stamp(planned.next, at);
      const patches = diff(current, next);
      if (patches.length === 0) continue;
      nextAt(current, next);
      const { what, before, after, entityId, rowId } = planned;
      out.entries.push({ what, before, after, entityId, ...(rowId ? { rowId } : {}), patches, at, kind: unit[0]?.kind ?? "review", index });
      out.loose.push(...planned.loose);
      current = next;
      tiesFresh = false;
    }
    out.state = withTies(current);
    return out.entries.length > 0 && refusal(state, out.state) ? null : out;
  };
  const batch = together();
  if (batch) return batch;
  // Something in the batch would break a rule: check each unit on its own.
  tick = 0;
  let current = state;
  const out: BatchOutcome = { state, entries: [], refused: [], loose: [] };
  for (const [index, unit] of units.entries()) {
    const at = new Date(base + tick).toISOString();
    const outcome = applyUnit(current, unit, { ...ctx, at });
    if (!outcome.ok) {
      out.refused.push({ unit, index, error: outcome.error });
      continue;
    }
    if (!outcome.entry) continue;
    nextAt(current, outcome.state);
    out.entries.push({ ...outcome.entry, at, kind: unit[0]?.kind ?? "review", index });
    out.loose.push(...outcome.loose);
    current = outcome.state;
  }
  out.state = current;
  return out;
}

/** The sync's changes in bulk, a unit each (`applyUnits`). */
export function applyChanges(state: TabState, changes: SyncChange[], ctx: ApplyContext): Omit<BatchOutcome, "refused"> & { refused: { change: SyncChange; error: string }[] } {
  const outcome = applyUnits(
    state,
    changes.map((c) => [c]),
    ctx,
  );
  return { ...outcome, refused: outcome.refused.flatMap(({ index, error }) => changes[index] ? [{ change: changes[index], error }] : []) };
}

/** Why patches can't be put back as they are: changed since, or onto a version that's gone. `undoEntry`'s first check. */
export function undoProblem(state: TabState, patches: Patch[]): string | null {
  if (patches.length === 0) return "There's nothing to undo";
  // Everything they touched is still as they left it.
  if (!patches.every((p) => deepEqual(readSlot(state, p.slot), p.after))) return "This changed again since: undo the newer change first";
  // What they put back lands on a row that's here, or one they bring back themselves (a payment you added). A version
  // that's gone for good (a bank row the bank sent a newer version of) has nothing to put it back on.
  const here = new Set(state.ledger.rows.map((r) => r.id));
  for (const p of patches) if (p.slot.k === "addedRow" && p.before !== undefined) here.add(p.slot.rowId);
  const onGone = patches.some((p) => p.before !== undefined && rowsOfSlot(p.slot).some((id) => !here.has(id)));
  return onGone ? "That version of this payment is gone, so there's nothing to put it back on" : null;
}

/**
 * Whether an entry can be undone now: exactly whether `undoEntry` would do it (its own checks, then every rule on the
 * result), so History's Undo button shows only when Undo works. Pure, on the state the screen already holds.
 */
export const canUndo = (state: TabState, entry: UndoOf): boolean => undoEntry(state, asUndo(entry), entry.madeByTab, entry.kind).ok;

/** An entry as Undo reads it: what it changed, the rows it names, and whether Tab made it and as what change, so History's answer is exactly what Undo runs. */
export interface UndoOf {
  patches: Patch[];
  entityId?: string;
  rowId?: string;
  madeByTab?: boolean;
  kind?: string;
}
const asUndo = (e: UndoOf) => ({ what: "", before: "", after: "", entityId: e.entityId ?? "", ...(e.rowId ? { rowId: e.rowId } : {}), patches: e.patches });

/**
 * Why Undo is held back on an entry that's still as it left it: something done since needs what it would take away
 * ("Jordan Lee's $43.20 on Whole Foods is paid back: unlink it first"), so History can say what to do first. Null
 * when Undo works, and when the entry changed again since (a newer change on the same things comes off first).
 */
export function undoHeldBack(state: TabState, entry: UndoOf): string | null {
  if (undoProblem(state, entry.patches)) return null;
  const outcome = undoEntry(state, asUndo(entry), entry.madeByTab, entry.kind);
  return outcome.ok ? null : outcome.error;
}


/**
 * Puts back exactly what `entry` changed, as a new entry of its own (checked
 * like any change). Undoing a pair Tab made on its own (`madeByTab`) is
 * unpairing it by hand: the two rows are also kept apart, so the next sync
 * doesn't pair them again (D7). Undoing Tab's carry of a pending row's labels to a posted row (`kind` carryOver) is
 * saying that posted row isn't what it became: exactly those two (the pending row it came from, its `entityId`, and
 * the posted row, its `rowId`) are kept apart, so the pending pick never offers it again (D15); the pairs rule above is
 * for pairs Tab's rules made, not a pair a carry moved or the sync turned around.
 */
export function undoEntry(state: TabState, entry: Pick<Entry, "what" | "before" | "after" | "entityId" | "rowId" | "patches" | "undid">, madeByTab = false, kind?: string): Outcome {
  const cannot = undoProblem(state, entry.patches);
  if (cannot) return { ok: false, error: cannot };
  let next = state;
  for (const p of [...entry.patches].reverse()) next = writeSlot(next, p.slot, p.before);
  // Labels put back on a row a remap has kept since: it counts by them again, nothing kept under them, as every change does.
  next = withoutLandedUnderLabels(next);
  let turnLoose: Loose[] = [];
  if (madeByTab && kind === "carryOver") {
    // Tab's carry, undone: the row it came from (`entityId`) and the row it went to (`rowId`), exactly, kept apart.
    // An entry from before carries recorded where they came from has both the same: nothing is kept apart (the pick
    // may ask again; it never guesses which row it came from).
    if (entry.rowId && entry.entityId !== entry.rowId) next = keepApart(next, entry.entityId, entry.rowId);
    // Put back, the pair this undo restored may wait on its dropped counted side again: it turns around at once, as the
    // sync would, so the money never counts nowhere (undoing the turn itself is refused: `pair-counts-nowhere`).
    const turned = turnWaiting(next, entry.patches.flatMap((p) => (p.slot.k === "pair" ? [p.slot.rowId] : [])));
    next = turned.state;
    turnLoose = turned.loose;
  } else if (madeByTab && kind !== "turnPair") {
    for (const p of entry.patches) {
      if (p.slot.k === "pair" && p.before === undefined && typeof p.after === "string") next = keepApart(next, p.slot.rowId, p.after);
    }
  }
  // Putting a split back can leave a payback made since on a share that's gone or smaller: it lets go, flagged, as any change's would.
  const settled = letGo(state, next);
  const gone = { state: settled.state, loose: [...turnLoose, ...settled.loose] };
  next = withTies(withoutEmptyCashPayments(gone.state));
  const problem = refusal(state, next);
  if (problem) return { ok: false, error: problem };
  // The undo keeps the change's own words, in their own order, whatever they hold (a category's name among them), and
  // says it undid it by `undid`: "Undid: Merged: Bars → Restaurants", never swapped under the original verb, which
  // reads as the opposite change. Undoing an undo is the change again, in the same words. What this undo lets go of is
  // its own, in `letGo`. No words are ever read back out of others.
  const lost = looseSaid(next, gone.loose).replace(/^, /, "");
  return {
    ok: true,
    state: next,
    entry: {
      what: entry.what,
      before: entry.before,
      after: entry.after,
      ...(entry.undid ? {} : { undid: true }),
      ...(lost ? { letGo: lost } : {}),
      // Undoing a carry is recorded on the row the labels went to, where the carry shows.
      entityId: kind === "carryOver" && entry.rowId ? entry.rowId : entry.entityId,
      ...(entry.rowId ? { rowId: entry.rowId } : {}),
      patches: diff(state, next),
    },
    loose: gone.loose,
  };
}
