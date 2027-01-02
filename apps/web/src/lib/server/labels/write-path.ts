import "server-only";

import { randomUUID } from "node:crypto";

import { schema as s, withUser, type Db, type UserTx } from "@tab/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { cardPaymentShape, findTransfers, indexLedger, NEW_YORK, purchaseDate, type RowId } from "@tab/ledger";

import { applyChange, applyUnits, undoEntry, type Entry, type SyncChange, type UndoOf } from "@/lib/labels/apply";
import { pairingInput, type Change } from "@/lib/labels/changes";
import { waitsForPosted } from "@/lib/labels/pair-check";
import { parseChange } from "@/lib/labels/schema";
import { previewOf, type Preview } from "@/lib/labels/sheets";
import { diff, rowsOfSlot, type Loose, type Patch, type Slot, type TabState, type Who } from "@/lib/labels/state";

import { formatDay } from "@/lib/dates";

import { loadState } from "./load";
import { persist } from "./persist";

/**
 * The one write path. Every change to labels, splits, links, categories,
 * people and starting balances goes through `change` (and `undo`): in one
 * transaction as the user, it loads their state, plans the change with the
 * money math, runs every check, and only then writes the patches together
 * with a history row. Anything refused writes nothing.
 */

/** A history entry, as the screens show it. */
export interface HistoryEntry {
  id: string;
  at: string;
  who: Who;
  what: string;
  before: string;
  after: string;
  /** The main thing it's about: a row, a person (a new one's id), a starting balance or a payment another way. */
  entityId: string;
  patches: Patch[];
  /** Rows it's about. */
  rows: string[];
  /** What kind of change it was (the write path's change kind, or "undo"), and the row it was about: what Undo reads. */
  kind: string;
  rowId?: string;
  /** A carry's: the row the labels went to, which its history shows it on (its `entityId` is the row they came from). Other entries show on their `entityId`. */
  madeOn?: string;
  /** Set on an undo: the entry it put back. */
  undoes?: string;
  /** On an undo: what putting the change back let go of ("Sam Park's $22.50 link came loose"). */
  letGo?: string;
  /** It undid a change: shown "Undid: …" (a redo, the undo of an undo, isn't). */
  undid?: boolean;
}

export type ChangeResult = { ok: true; entry: HistoryEntry | null; loose: Loose[] } | { ok: false; error: string };

type StoredSlot = { slot: Slot; value?: unknown };

/** One writer per user at a time, so two changes never both pass the checks on the same old state. */
export const lockUser = (tx: UserTx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);

function toEntry(e: typeof s.labelEvents.$inferSelect): HistoryEntry {
  const before = (e.before as StoredSlot[] | null) ?? [];
  const after = (e.after as StoredSlot[] | null) ?? [];
  const patches: Patch[] = before.map((b, i) => ({ slot: b.slot, before: b.value, after: after[i]?.value }));
  return {
    id: e.id,
    at: e.createdAt.toISOString(),
    who: e.actor,
    what: e.what,
    before: e.beforeWords,
    after: e.afterWords,
    entityId: e.entityId,
    patches,
    // A pair is about both its rows: the hidden one (its slot) and the one that counts (its value).
    rows: [
      ...new Set([
        ...(e.transactionId ? [e.transactionId] : []),
        ...patches.flatMap((p) => [...rowsOfSlot(p.slot), ...(p.slot.k === "pair" ? [p.before, p.after].filter((v): v is string => typeof v === "string") : [])]),
      ]),
    ],
    kind: e.entity,
    ...(e.transactionId ? { rowId: e.transactionId } : {}),
    // A carry's own thing is the row it came from (`entityId`, for Undo); it was made on the row it went to.
    ...(e.entity === "carryOver" && e.transactionId ? { madeOn: e.transactionId } : {}),
    ...(e.undoesId ? { undoes: e.undoesId } : {}),
    ...(e.letGoWords ? { letGo: e.letGoWords } : {}),
    ...(e.undid ? { undid: true } : {}),
  };
}

/** How Undo reads a history entry, the one place: what it changed, its rows, whether Tab made it, and as what change. Undo, Save's Undo and History's Undo button all read it. */
export const undoOf = (e: HistoryEntry): UndoOf => ({ patches: e.patches, entityId: e.entityId, ...(e.rowId ? { rowId: e.rowId } : {}), madeByTab: e.who !== "user", kind: e.kind });

async function record(tx: UserTx, userId: string, who: Who, entity: string, entry: Entry, at: string, undoes?: string): Promise<HistoryEntry> {
  const [written] = await recordAll(tx, userId, who, [{ entity, entry, at, ...(undoes ? { undoes } : {}) }]);
  if (!written) throw new Error("write path: history row wasn't written");
  return written;
}

/** History rows for many entries, in one insert, oldest first. */
async function recordAll(tx: UserTx, userId: string, who: Who, items: { entity: string; entry: Entry; at: string; undoes?: string }[]): Promise<HistoryEntry[]> {
  if (items.length === 0) return [];
  const rows = await tx
    .insert(s.labelEvents)
    .values(
      items.map(({ entity, entry, at, undoes }) => ({
        userId,
        actor: who,
        entity,
        entityId: entry.entityId,
        transactionId: entry.rowId ?? null,
        // JSON drops `undefined`: a slot with no value was "not set".
        before: entry.patches.map((p): StoredSlot => ({ slot: p.slot, value: p.before })),
        after: entry.patches.map((p): StoredSlot => ({ slot: p.slot, value: p.after })),
        what: entry.what,
        beforeWords: entry.before,
        afterWords: entry.after,
        letGoWords: entry.letGo ?? "",
        undid: entry.undid ?? false,
        undoesId: undoes ?? null,
        createdAt: new Date(at),
      })),
    )
    .returning();
  if (rows.length !== items.length) throw new Error("write path: history rows weren't written");
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(toEntry);
}

/** Plans one change on `state`, and if it's sound writes its patches and history row. Inside the caller's locked transaction. */
async function commit(tx: UserTx, userId: string, who: Who, state: TabState, c: Change): Promise<ChangeResult & { state?: TabState }> {
  const at = new Date().toISOString();
  const outcome = applyChange(state, c, { who, at, newId: randomUUID });
  if (!outcome.ok) return outcome;
  if (!outcome.entry) return { ok: true, entry: null, loose: [], state };
  await persist(tx, userId, who, outcome.entry.patches);
  const entry = await record(tx, userId, who, c.kind, outcome.entry, at);
  return { ok: true, entry, loose: outcome.loose, state: outcome.state };
}

/** What a batch wrote: each change's history entry, and the ones refused and why. */
export interface BatchRun {
  entries: HistoryEntry[];
  refused: { change: SyncChange; error: string }[];
}

/**
 * Units on `state`, inside the caller's locked transaction: planned and checked
 * together (`applyUnits`), then their patches written at once and a history row
 * for each in one insert. A batch of any size is a few queries. Each entry keeps
 * its unit's place in the batch (`index`).
 */
export async function commitUnits(
  tx: UserTx,
  userId: string,
  who: Who,
  state: TabState,
  units: readonly (readonly Change[])[],
): Promise<{ entries: (HistoryEntry & { index: number })[]; refused: { index: number; error: string }[]; state: TabState }> {
  if (units.length === 0) return { entries: [], refused: [], state };
  const outcome = applyUnits(state, units, { who, at: new Date().toISOString(), newId: randomUUID });
  const refused = outcome.refused.map(({ index, error }) => ({ index, error }));
  if (outcome.entries.length === 0) return { entries: [], refused, state };
  // The net patches: a slot two changes touched is written once, as the last left it. Each change's own say who made each pair.
  await persist(
    tx,
    userId,
    who,
    diff(state, outcome.state),
    outcome.entries.map((e) => e.patches),
  );
  const written = await recordAll(
    tx,
    userId,
    who,
    outcome.entries.map(({ at, kind, index: _, ...entry }) => ({ entity: kind, entry, at })),
  );
  // recordAll returns them oldest first, as the batch made them: the same order as its entries.
  const entries = written.map((e, i) => ({ ...e, index: outcome.entries[i]?.index ?? -1 }));
  return { entries, refused, state: outcome.state };
}

/** Many sync changes on `state`, a unit each (`commitUnits`). */
async function commitAll(tx: UserTx, userId: string, who: Who, state: TabState, changes: SyncChange[]): Promise<BatchRun & { state: TabState }> {
  const run = await commitUnits(
    tx,
    userId,
    who,
    state,
    changes.map((c) => [c]),
  );
  return {
    entries: run.entries.map(({ index: _, ...e }) => e),
    refused: run.refused.flatMap(({ index, error }) => (changes[index] ? [{ change: changes[index], error }] : [])),
    state: run.state,
  };
}

/**
 * The sync's changes in bulk (labels moving to a row's next version, pairs), in
 * a transaction already open as `userId`: the state is loaded once for all of
 * them. A refused change writes nothing; the others stand.
 */
export async function changesIn(tx: UserTx, userId: string, who: Who, changes: SyncChange[]): Promise<BatchRun> {
  if (changes.length === 0) return { entries: [], refused: [] };
  await lockUser(tx, userId);
  const { entries, refused } = await commitAll(tx, userId, who, await loadState(tx, userId), changes);
  return { entries, refused };
}

/** Make a change as `userId`. `input` is checked for shape; ids that aren't the user's are refused as "isn't here". */
export async function change(db: Db, userId: string, who: Who, input: Change | unknown): Promise<ChangeResult> {
  const parsed = parseChange(input);
  if (!parsed) return { ok: false, error: "That change isn't one Tab knows" };
  return withUser(db, userId, (tx) => changeIn(tx, userId, who, parsed));
}

/**
 * The same, inside a transaction already open as `userId` (withUser): the
 * bank sync's, so labels move in the same transaction as the rows they move to.
 * A refusal writes nothing; the caller's other work stands.
 */
export async function changeIn(tx: UserTx, userId: string, who: Who, parsed: Change): Promise<ChangeResult> {
  await lockUser(tx, userId);
  const { state: _, ...result } = await commit(tx, userId, who, await loadState(tx, userId), parsed);
  return result;
}

export interface PairingRun {
  /** One history entry per pair made (who: sync). */
  paired: HistoryEntry[];
  /** Pairs taken apart before the rules ran (who: sync): a side the bank dropped or replaced, or a card payment an older rule paired that the rule no longer allows. */
  unpaired: HistoryEntry[];
  /** Pairs the rules found that the write path refused, and why (they stay unpaired). */
  refused: { hidden: RowId; counted: RowId; error: string }[];
  /** Every open tie after the run: row → its possible matches. */
  ties: Record<RowId, RowId[]>;
}

/**
 * Transfer pairing for one user (rule 5), run by the sync after rows arrive
 * and callable any time: the rules in @tab/ledger find the same money in two
 * places; each pair is made through the write path as its own change (who:
 * sync); what's left with two or more matches is a tie for you to pick
 * (ties are derived, so there's nothing to store). Running it twice changes
 * nothing the second time.
 */
export async function runPairing(db: Db, userId: string): Promise<PairingRun> {
  return withUser(db, userId, (tx) => runPairingIn(tx, userId));
}

/** The same, inside a transaction already open as `userId`: the bank sync's, right after it writes the rows. */
export async function runPairingIn(tx: UserTx, userId: string): Promise<PairingRun> {
  await lockUser(tx, userId);
  const loaded = await loadState(tx, userId);
  // First, pairs that no longer hold come apart, through the write path as sync, with history: each row counts by its
  // own type again. Before the rules run, so a row they free can pair again in the same run (or raise a tie).
  // - A pair the bank took a row out of: dropped (removed) or no longer current (replaced by a version its labels
  //   didn't move to). Kept, it would hide the live side behind money that isn't there ($0 counted) or hold the live
  //   side away from the row the bank sent again (counted twice). Every pair Tab's rules made (they find the row
  //   sent in its place); a pair you made by hand too, unless its dropped side was pending, where it waits for the
  //   posted row as your other labels do (D12).
  // - Card payments Tab paired under an older, looser rule (a Zelle to a friend could pass) that the rule no longer
  //   allows (D9).
  const byRule = await tx
    .select({ hidden: s.transferPairs.hiddenTransactionId, counted: s.transferPairs.countedTransactionId })
    .from(s.transferPairs)
    .where(and(eq(s.transferPairs.userId, userId), eq(s.transferPairs.pairedBy, "rule")));
  const ruleMade = new Set(byRule.map((p) => p.hidden));
  const at = indexLedger(loaded.ledger);
  const kinds = new Map<string | null, string>(loaded.accounts.map((a) => [a.id, a.kind]));
  const stale = Object.entries(loaded.pairs).flatMap(([h, c]): SyncChange[] => {
    const hidden = at.row(h);
    const counted = at.row(c);
    if (!hidden || !counted || hidden.removed || counted.removed) {
      // A pair Tab's rules made comes apart: the rules find the row the bank sent in its place (or ask), whatever it is.
      // A pair you made by hand stays on a pending row the bank dropped, like the rest of your labels on it: the sync
      // moves it to the posted row (by name, or by the pending rule). Any other dropped or replaced side comes apart.
      const handMadeOnPending = !ruleMade.has(h) && hidden !== undefined && counted !== undefined && waitsForPosted(hidden, counted);
      if (!handMadeOnPending) return [{ kind: "unpair", hiddenRowId: h }];
      // While it waits, the money counts once, never nowhere: a dropped counted side hands over to the side still
      // here, at once (D15). If that can't be done in words Tab can keep, it waits as it is and asks after a week.
      return counted.removed && !hidden.removed ? [{ kind: "turnPair", hiddenRowId: h }] : [];
    }
    const cardShaped = kinds.get(counted.accountId) === "credit" && counted.amount > 0;
    return ruleMade.has(h) && cardShaped && !cardPaymentShape(hidden, counted, loaded.accounts) ? [{ kind: "unpair", hiddenRowId: h }] : [];
  });
  const apart = await commitAll(tx, userId, "sync", loaded, stale);
  // Then every pair the rules find, all in one batch: one entry per pair.
  const found = findTransfers(pairingInput(apart.state)).pairs;
  const made = await commitAll(
    tx,
    userId,
    "sync",
    apart.state,
    found.map((m): SyncChange => ({ kind: "pairTransfer", hiddenRowId: m.hidden, countedRowId: m.counted })),
  );
  return {
    unpaired: apart.entries,
    paired: made.entries,
    refused: made.refused.flatMap(({ change, error }) => (change.kind === "pairTransfer" ? [{ hidden: change.hiddenRowId, counted: change.countedRowId, error }] : [])),
    ties: made.state.ties,
  };
}

/** Undo a history entry exactly, as a new entry of its own. */
export async function undo(db: Db, userId: string, who: Who, entryId: unknown): Promise<ChangeResult> {
  if (typeof entryId !== "string" || !UUID.test(entryId)) return { ok: false, error: "There's nothing to undo" };
  return withUser(db, userId, async (tx) => {
    await lockUser(tx, userId);
    const [event] = await tx.select().from(s.labelEvents).where(and(eq(s.labelEvents.userId, userId), eq(s.labelEvents.id, entryId)));
    if (!event) return { ok: false, error: "There's nothing to undo" };
    const old = toEntry(event);
    const state = await loadState(tx, userId);
    const of = undoOf(old);
    const outcome = undoEntry(state, { ...old, ...of }, of.madeByTab, of.kind);
    if (!outcome.ok || !outcome.entry) return outcome.ok ? { ok: true, entry: null, loose: [] } : outcome;
    await persist(tx, userId, who, outcome.entry.patches);
    const entry = await record(tx, userId, who, "undo", outcome.entry, new Date().toISOString(), event.id);
    return { ok: true, entry, loose: [] };
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Undo several entries together (Save's Undo in To review), inside the caller's locked transaction: newest first,
 * each planned on what undoing the ones after it left, and each written as a new entry of its own, exactly as
 * undoing them one at a time would. All or nothing: if any can't be undone (it changed again since), none is.
 */
export async function undoAllIn(
  tx: UserTx,
  userId: string,
  who: Who,
  entryIds: unknown,
): Promise<{ ok: true; entries: HistoryEntry[]; state: TabState } | { ok: false; error: string }> {
  const ids = Array.isArray(entryIds) && entryIds.length <= 5000 && entryIds.every((id) => typeof id === "string" && UUID.test(id)) ? [...new Set(entryIds as string[])] : [];
  if (ids.length === 0) return { ok: false, error: "There's nothing to undo" };
  const events = await tx.select().from(s.labelEvents).where(and(eq(s.labelEvents.userId, userId), inArray(s.labelEvents.id, ids)));
  if (events.length !== ids.length) return { ok: false, error: "There's nothing to undo" };
  // Newest first: the reverse of the order they were made in.
  events.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || ids.indexOf(b.id) - ids.indexOf(a.id));
  const start = await loadState(tx, userId);
  let state = start;
  const undone: { entry: Entry; undoes: string }[] = [];
  for (const event of events) {
    const old = toEntry(event);
    const of = undoOf(old);
    const outcome = undoEntry(state, { ...old, ...of }, of.madeByTab, of.kind);
    if (!outcome.ok) return outcome;
    if (!outcome.entry) continue;
    state = outcome.state;
    undone.push({ entry: outcome.entry, undoes: event.id });
  }
  await persist(
    tx,
    userId,
    who,
    diff(start, state),
    undone.map((u) => u.entry.patches),
  );
  const at = new Date().toISOString();
  const entries = await recordAll(
    tx,
    userId,
    who,
    undone.map((u) => ({ entity: "undo", entry: u.entry, at, undoes: u.undoes })),
  );
  return { ok: true, entries, state };
}

/**
 * Every history entry, oldest first (or only those about one row, any version of it: a row you added and then
 * edited keeps what happened to it before the edit, and so does a bank row's new version).
 */
export async function history(db: Db, userId: string, rowId?: string): Promise<HistoryEntry[]> {
  return (await historyWithVersions(db, userId, rowId)).entries;
}

/** Another row an entry was made on: its name as stored, and every version of it (the bank's newer ones, your edits). */
export interface OtherRow {
  name: string;
  versions: string[];
}

/**
 * The row an entry was made on, for another row's history (a purchase retyped, on its payment's): by identity (never
 * any version of this row), found in the state as it loads, whichever version of it that holds (so a newer version the
 * bank sent, or a row it dropped, is still it, named and dated the way every screen does), and with its day when it
 * shares this row's name (two Venmos from Sam). A row the state no longer holds (a payment you added and deleted) is
 * named as stored.
 */
export function onOf(
  state: TabState,
  entry: HistoryEntry,
  rowId: string | undefined,
  versions: readonly string[],
  others: Readonly<Record<string, OtherRow>>,
  thisYear: string,
): { on?: string } {
  const madeOn = entry.madeOn ?? entry.entityId;
  if (!rowId || versions.includes(madeOn)) return {};
  const other = others[madeOn];
  if (!other) return {};
  const row = state.ledger.rows.find((r) => other.versions.includes(r.id));
  const name = row?.name ?? other.name;
  const here = state.ledger.rows.find((r) => versions.includes(r.id));
  if (!row || name !== here?.name) return { on: name };
  return { on: `${name} · ${formatDay(purchaseDate(row, NEW_YORK), thisYear)}` };
}

/**
 * The same, with every version id of `rowId` (a bank row's next versions, a payment you added and edited): the row, by
 * identity; and each other row those entries were made on (`OtherRow`), in one read.
 */
export async function historyWithVersions(
  db: Db,
  userId: string,
  rowId?: string,
): Promise<{ entries: HistoryEntry[]; versions: string[]; others: Record<string, OtherRow> }> {
  return withUser(db, userId, async (tx) => {
    const all = (await tx.select().from(s.labelEvents).where(eq(s.labelEvents.userId, userId)).orderBy(asc(s.labelEvents.createdAt), asc(s.labelEvents.id))).map(toEntry);
    if (!rowId) return { entries: all, versions: [], others: {} };
    if (!UUID.test(rowId)) return { entries: all.filter((e) => e.rows.includes(rowId)), versions: [rowId], others: {} };
    const same = await tx.execute<{ id: string }>(sql`select v.id::text as id from transactions t
      join transactions v on v.user_id = t.user_id and v.provider = t.provider and v.provider_transaction_id = t.provider_transaction_id
      where t.user_id = ${userId} and t.id = ${rowId}::uuid`);
    const mine = new Set([rowId, ...same.map((r) => r.id)]);
    const entries = all.filter((e) => e.rows.some((id) => mine.has(id)));
    // Only the other rows this row's own entries were made on, every version of each, one array parameter.
    const ids = [...new Set(entries.map((e) => e.madeOn ?? e.entityId).filter((id) => UUID.test(id) && !mine.has(id)))];
    const found = ids.length
      ? await tx.execute<{ id: string; name: string | null; versions: string[] }>(sql`select e.id::text as id, e.merchant as name, array_agg(v.id::text) as versions
          from transactions e
          join transactions v on v.user_id = e.user_id and v.provider = e.provider and v.provider_transaction_id = e.provider_transaction_id
          where e.user_id = ${userId} and e.id = any(${`{${ids.join(",")}}`}::uuid[])
          group by e.id, e.merchant`)
      : [];
    return { entries, versions: [...mine], others: Object.fromEntries(found.map((r) => [r.id, { name: r.name ?? "a payment", versions: r.versions }])) };
  });
}

/** The row a change is about, for its preview. */
function rowOf(c: Change): string | undefined {
  if ("rowId" in c) return c.rowId;
  if ("paymentRowId" in c) return c.paymentRowId;
  if ("share" in c && "rowId" in c.share) return c.share.rowId;
  return undefined;
}

/**
 * What a change would do, without saving it: planned and checked exactly as
 * `change` would, on the state as it is now, and read back with the ledger.
 * Nothing is written, so the screens can show live amounts as you type.
 */
export async function preview(db: Db, userId: string, input: Change | unknown): Promise<Preview> {
  const parsed = parseChange(input);
  if (!parsed) return { ok: false, error: "That change isn't one Tab knows" };
  return withUser(db, userId, async (tx) => {
    const state = await loadState(tx, userId);
    const outcome = applyChange(state, parsed, { who: "user", at: new Date().toISOString(), newId: randomUUID });
    if (!outcome.ok) return outcome;
    return previewOf(state, outcome.state, rowOf(parsed), outcome.entry !== null);
  });
}
