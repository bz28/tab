import "server-only";

import { randomUUID } from "node:crypto";

import { schema as s, withUser, type Db, type UserTx } from "@tab/db";
import { and, asc, eq, sql } from "drizzle-orm";

import { findTransfers, paysThisCard, type RowId } from "@tab/ledger";

import { applyChange, undoEntry, type Entry } from "@/lib/labels/apply";
import { pairingInput, type Change } from "@/lib/labels/changes";
import { parseChange } from "@/lib/labels/schema";
import { previewOf, type Preview } from "@/lib/labels/sheets";
import { rowsOfSlot, type Loose, type Patch, type Slot, type TabState, type Who } from "@/lib/labels/state";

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
  patches: Patch[];
  /** Rows it's about. */
  rows: string[];
  /** Set on an undo: the entry it put back. */
  undoes?: string;
}

export type ChangeResult = { ok: true; entry: HistoryEntry | null; loose: Loose[] } | { ok: false; error: string };

type StoredSlot = { slot: Slot; value?: unknown };

/** One writer per user at a time, so two changes never both pass the checks on the same old state. */
const lockUser = (tx: UserTx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);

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
    patches,
    // A pair is about both its rows: the hidden one (its slot) and the one that counts (its value).
    rows: [
      ...new Set([
        ...(e.transactionId ? [e.transactionId] : []),
        ...patches.flatMap((p) => [...rowsOfSlot(p.slot), ...(p.slot.k === "pair" ? [p.before, p.after].filter((v): v is string => typeof v === "string") : [])]),
      ]),
    ],
    ...(e.undoesId ? { undoes: e.undoesId } : {}),
  };
}

async function record(tx: UserTx, userId: string, who: Who, entity: string, entry: Entry, at: string, undoes?: string): Promise<HistoryEntry> {
  const [row] = await tx
    .insert(s.labelEvents)
    .values({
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
      undoesId: undoes ?? null,
      createdAt: new Date(at),
    })
    .returning();
  if (!row) throw new Error("write path: history row wasn't written");
  return toEntry(row);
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
  /** Card payments an older rule paired that the rule no longer allows, taken apart (who: sync). */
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
  let state = await loadState(tx, userId);
  const run: PairingRun = { paired: [], unpaired: [], refused: [], ties: {} };
  // Card payments Tab paired under an older, looser rule (a Zelle to a friend could pass) that the rule no longer
  // allows come apart, through the write path as sync, with history: each row counts by its own type again (D9).
  const byRule = await tx
    .select({ hidden: s.transferPairs.hiddenTransactionId, counted: s.transferPairs.countedTransactionId })
    .from(s.transferPairs)
    .where(and(eq(s.transferPairs.userId, userId), eq(s.transferPairs.pairedBy, "rule")));
  for (const pair of byRule) {
    const hidden = state.ledger.rows.find((r) => r.id === pair.hidden);
    const counted = state.ledger.rows.find((r) => r.id === pair.counted);
    const cardShaped = counted && state.accounts.find((a) => a.id === counted.accountId)?.kind === "credit" && counted.amount > 0;
    if (!hidden || !counted || !cardShaped || paysThisCard(hidden, counted, state.accounts)) continue;
    const result = await commit(tx, userId, "sync", state, { kind: "unpair", hiddenRowId: hidden.id });
    if (result.ok && result.state) state = result.state;
    if (result.ok && result.entry) run.unpaired.push(result.entry);
  }
  for (const m of findTransfers(pairingInput(state)).pairs) {
    const result = await commit(tx, userId, "sync", state, { kind: "pairTransfer", hiddenRowId: m.hidden, countedRowId: m.counted });
    if (!result.ok) {
      run.refused.push({ hidden: m.hidden, counted: m.counted, error: result.error });
      continue;
    }
    if (result.state) state = result.state;
    if (result.entry) run.paired.push(result.entry);
  }
  run.ties = state.ties;
  return run;
}

/** Undo a history entry exactly, as a new entry of its own. */
export async function undo(db: Db, userId: string, who: Who, entryId: unknown): Promise<ChangeResult> {
  if (typeof entryId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entryId)) return { ok: false, error: "There's nothing to undo" };
  return withUser(db, userId, async (tx) => {
    await lockUser(tx, userId);
    const [event] = await tx.select().from(s.labelEvents).where(and(eq(s.labelEvents.userId, userId), eq(s.labelEvents.id, entryId)));
    if (!event) return { ok: false, error: "There's nothing to undo" };
    const old = toEntry(event);
    const state = await loadState(tx, userId);
    const outcome = undoEntry(state, { ...old, entityId: event.entityId, ...(event.transactionId ? { rowId: event.transactionId } : {}) }, event.actor !== "user");
    if (!outcome.ok || !outcome.entry) return outcome.ok ? { ok: true, entry: null, loose: [] } : outcome;
    await persist(tx, userId, who, outcome.entry.patches);
    const entry = await record(tx, userId, who, "undo", outcome.entry, new Date().toISOString(), event.id);
    return { ok: true, entry, loose: [] };
  });
}

/** Every history entry, oldest first (or only those about one row). */
export async function history(db: Db, userId: string, rowId?: string): Promise<HistoryEntry[]> {
  const events = await withUser(db, userId, (tx) =>
    tx.select().from(s.labelEvents).where(eq(s.labelEvents.userId, userId)).orderBy(asc(s.labelEvents.createdAt), asc(s.labelEvents.id)),
  );
  const entries = events.map(toEntry);
  return rowId ? entries.filter((e) => e.rows.includes(rowId)) : entries;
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
