import "server-only";

import { randomUUID } from "node:crypto";

import { schema as s, withUser, type Db, type UserTx } from "@tab/db";
import { withMoneyLeft, type RowId } from "@tab/ledger";
import { and, eq, inArray } from "drizzle-orm";

import {
  confirmOrder,
  draftStatus,
  draftUnit,
  parseDraft,
  retarget,
  rowVersion,
  whatChanges,
  type DraftView,
  type Seen,
  type StoredDraft,
  type WhatChanges,
} from "@/lib/labels/drafts";
import { askedPicks, pairChecks } from "@/lib/labels/pair-check";
import { applyUnits } from "@/lib/labels/apply";
import type { TabState } from "@/lib/labels/state";

import { calendarNow } from "@/lib/server/clock";
import { pendingToPick } from "@/lib/server/plaid/questions";

import { loadState } from "./load";
import { needsReview } from "./read";
import { commitUnits, lockUser, undoAllIn, type HistoryEntry } from "./write-path";

/**
 * To review's drafts on the server: saved per user and row, read only by To
 * review, and confirmed through the one write path in one batch. Saving or
 * clearing a draft writes no history and changes nothing that counts: drafts
 * aren't labels. Every function runs as the signed-in user (row-level
 * security), so a draft is only ever about your own rows.
 */

/** Your drafts as stored; one that no longer reads as a draft (an older shape) is left out. */
export async function loadDrafts(tx: UserTx, userId: string): Promise<StoredDraft[]> {
  const rows = await tx.select().from(s.reviewDrafts).where(eq(s.reviewDrafts.userId, userId)).orderBy(s.reviewDrafts.updatedAt);
  return rows.flatMap((r) => {
    const draft = parseDraft(r.transactionId, r.draft);
    return draft ? [{ rowId: r.transactionId, draft, rowVersion: r.rowVersion, draftedAmount: r.draftedAmountCents }] : [];
  });
}

/** Each stored draft with whether it still stands (`draftStatus`). */
export const draftViews = (state: TabState, pendingPicks: Record<RowId, RowId[]>, stored: StoredDraft[]): DraftView[] =>
  stored.map((d) => ({ rowId: d.rowId, draft: d.draft, seen: { version: d.rowVersion, amount: d.draftedAmount }, ...draftStatus(state, pendingPicks, d) }));

/** Your drafts, with whether each still stands, as the server holds them now: what the screen shows after a draft write it couldn't hear back from, or a read that may predate one. */
export async function readDrafts(db: Db, userId: string): Promise<DraftView[]> {
  return withUser(db, userId, async (tx) => {
    const state = await loadState(tx, userId);
    return draftViews(state, await picksOf(tx, state), await loadDrafts(tx, userId));
  });
}

const picksOf = async (tx: UserTx, state: TabState) => askedPicks(state, await pendingToPick(tx));

export type { Seen };

export type DraftResult = { ok: true; draft: DraftView } | { ok: false; error: string };

const isSeen = (v: unknown): v is Seen =>
  typeof v === "object" && v !== null && typeof (v as Seen).version === "string" && (v as Seen).version.length <= 64 && Number.isSafeInteger((v as Seen).amount);

/**
 * Saves a card's draft, as the row was on your screen (`seen`), never as the server has it now: a row changed
 * somewhere else since your screen read it asks you to look again, instead of your answer quietly going over it.
 * Only for a row of yours that To review holds (or that already has a draft to look at again). A draft from the
 * browser is checked for shape and that it's about this row.
 */
export async function saveDraft(db: Db, userId: string, rowId: unknown, input: unknown, seen: unknown, now: string = calendarNow().toISOString()): Promise<DraftResult> {
  if (typeof rowId !== "string") return { ok: false, error: "That row isn't here" };
  const draft = parseDraft(rowId, input);
  if (!draft || !isSeen(seen)) return { ok: false, error: "That isn't an answer Tab knows" };
  return withUser(db, userId, async (tx) => {
    const state = await loadState(tx, userId);
    const row = state.ledger.rows.find((r) => r.id === rowId);
    if (!row) return { ok: false, error: "That row isn't here" };
    const picks = await picksOf(tx, state);
    const [had] = await tx.select({ id: s.reviewDrafts.transactionId }).from(s.reviewDrafts).where(and(eq(s.reviewDrafts.userId, userId), eq(s.reviewDrafts.transactionId, rowId)));
    if (!had && !needsReview(state, picks, row, pairChecks(state, now, picks), new Set(withMoneyLeft(state.ledger).map((m) => m.rowId)))) return { ok: false, error: `${row.name} isn't in To review any more` };
    const stored: StoredDraft = { rowId, draft, rowVersion: seen.version, draftedAmount: seen.amount };
    const status = draftStatus(state, picks, stored);
    if (status.status === "dropped") return { ok: false, error: status.why ?? "That row isn't here" };
    const values = { userId, transactionId: rowId, rowVersion: stored.rowVersion, draftedAmountCents: stored.draftedAmount, draft, updatedAt: new Date() };
    await tx
      .insert(s.reviewDrafts)
      .values(values)
      .onConflictDoUpdate({ target: [s.reviewDrafts.userId, s.reviewDrafts.transactionId], set: { rowVersion: values.rowVersion, draftedAmountCents: values.draftedAmountCents, draft, updatedAt: values.updatedAt } });
    return { ok: true, draft: { rowId, draft, seen: { version: stored.rowVersion, amount: stored.draftedAmount }, ...status } };
  });
}

/** Clears a card's draft: it's To do again. A row with no draft (of yours) has none afterwards either: done. */
export async function clearDraft(db: Db, userId: string, rowId: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof rowId !== "string") return { ok: false, error: "That row isn't here" };
  await withUser(db, userId, (tx) => tx.delete(s.reviewDrafts).where(and(eq(s.reviewDrafts.userId, userId), eq(s.reviewDrafts.transactionId, rowId))));
  return { ok: true };
}

/** What Confirm did (or, as a preview, would do): the drafts saved, the ones refused and why, and what moved. */
export interface ConfirmRun {
  confirmed: RowId[];
  /** Asked for, and not saved: why, in words (it stays drafted). */
  refused: { rowId: RowId; error: string }[];
  changes: WhatChanges;
  /** The history entries written, one per card (none in a preview). */
  entries: HistoryEntry[];
}

const isRowIdList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 5000 && v.every((x) => typeof x === "string");

/**
 * Confirm: the drafts you kept (`rowIds`) through the one write path, as one batch in one transaction: each a unit
 * (its answer and its category) and one history entry, in `confirmOrder`. Each draft is checked again here, as the
 * rows are now: one that needs another look or was dropped isn't saved, and one the write path refuses (say the
 * share it links was paid since) stays drafted with why; the rest are saved. Confirmed drafts and dropped ones are
 * removed. `preview` plans and checks exactly the same and writes nothing (the summary's "what changes").
 */
export async function confirmDrafts(db: Db, userId: string, rowIds: unknown, mode: "confirm" | "preview"): Promise<ConfirmRun> {
  const asked = isRowIdList(rowIds) ? new Set(rowIds) : new Set<string>();
  return withUser(db, userId, async (tx) => {
    if (mode === "confirm") await lockUser(tx, userId);
    const state = await loadState(tx, userId);
    const views = draftViews(state, await picksOf(tx, state), await loadDrafts(tx, userId));
    const notReady = views.filter((d) => asked.has(d.rowId) && d.status !== "ready").map((d) => ({ rowId: d.rowId, error: d.why ?? "Look at it again first" }));
    const chosen = confirmOrder(
      state,
      views.filter((d) => asked.has(d.rowId) && d.status === "ready"),
    );
    const units = chosen.map((d) => draftUnit(d.rowId, d.draft));
    const refusedOf = (refused: { index: number; error: string }[]) => refused.flatMap(({ index, error }) => (chosen[index] ? [{ rowId: chosen[index].rowId, error }] : []));
    // A draft that changes nothing (Just me on a row that was just you) still confirms: its draft goes, the row stays as it is.
    const savedOf = (refused: { rowId: RowId }[]) => chosen.map((d) => d.rowId).filter((id) => !refused.some((r) => r.rowId === id));
    if (mode === "preview") {
      const outcome = applyUnits(state, units, { who: "user", at: new Date().toISOString(), newId: randomUUID });
      const refused = refusedOf(outcome.refused);
      const confirmed = savedOf(refused);
      return { confirmed, refused: [...notReady, ...refused], changes: whatChanges(state, outcome.state, confirmed), entries: [] };
    }
    const run = await commitUnits(tx, userId, "user", state, units);
    const refused = refusedOf(run.refused);
    const confirmed = savedOf(refused);
    const gone = [...confirmed, ...views.filter((d) => d.status === "dropped").map((d) => d.rowId)];
    if (gone.length) await tx.delete(s.reviewDrafts).where(and(eq(s.reviewDrafts.userId, userId), inArray(s.reviewDrafts.transactionId, gone)));
    return { confirmed, refused: [...notReady, ...refused], changes: whatChanges(state, run.state, confirmed), entries: run.entries.map(({ index: _, ...e }) => e) };
  });
}

/** What Save's Undo did: the history entries it wrote (one per card it undid), and the cards back to not saved yet. */
export type UndoSaveResult = { ok: true; entries: HistoryEntry[]; restored: RowId[] } | { ok: false; error: string };

/**
 * Save's Undo: the entries one Save wrote, undone together in one transaction (`undoAllIn`: each a new entry, all
 * or nothing), and the answers back as drafts, so the cards are exactly as they were before you pressed Save: not
 * saved yet, on any device. A draft goes back only for a row those entries were about, checked for shape like any
 * draft, and drafted on the row as the undo leaves it. A row that has a newer draft keeps it.
 */
export async function undoSave(db: Db, userId: string, entryIds: unknown, drafts: unknown): Promise<UndoSaveResult> {
  const given = Array.isArray(drafts) && drafts.length <= 5000 ? (drafts as unknown[]) : [];
  return withUser(db, userId, async (tx) => {
    await lockUser(tx, userId);
    const undone = await undoAllIn(tx, userId, "user", entryIds);
    if (!undone.ok) return undone;
    const rows = new Set(undone.entries.flatMap((e) => [e.entityId, ...e.rows]));
    const back = given.flatMap((d) => {
      const rowId = typeof d === "object" && d !== null ? (d as { rowId?: unknown }).rowId : undefined;
      if (typeof rowId !== "string" || !rows.has(rowId)) return [];
      const draft = parseDraft(rowId, (d as { draft?: unknown }).draft);
      const row = undone.state.ledger.rows.find((r) => r.id === rowId);
      return draft && row ? [{ userId, transactionId: rowId, rowVersion: rowVersion(undone.state, rowId), draftedAmountCents: row.amount, draft, updatedAt: new Date() }] : [];
    });
    const restored = back.length
      ? await tx
          .insert(s.reviewDrafts)
          .values(back)
          .onConflictDoNothing({ target: [s.reviewDrafts.userId, s.reviewDrafts.transactionId] })
          .returning({ rowId: s.reviewDrafts.transactionId })
      : [];
    return { ok: true, entries: undone.entries, restored: restored.map((r) => r.rowId) };
  });
}

/**
 * The bank replaced rows (a pending charge posted, a new version): each draft moves to the row that replaces its
 * own, as the labels do, keeping the version it was drafted on, so a changed amount asks you to look again. In the
 * sync's transaction. A row that already has a draft keeps its own.
 */
export async function carryDrafts(tx: UserTx, userId: string, moves: { fromRowId: string; toRowId: string }[]): Promise<void> {
  if (moves.length === 0) return;
  const rows = await tx
    .select({ rowId: s.reviewDrafts.transactionId, draft: s.reviewDrafts.draft })
    .from(s.reviewDrafts)
    .where(and(eq(s.reviewDrafts.userId, userId), inArray(s.reviewDrafts.transactionId, [...new Set(moves.flatMap((m) => [m.fromRowId, m.toRowId]))])));
  const drafts = new Map(rows.map((r) => [r.rowId, r.draft]));
  // In order: a row the bank changed twice in one sync moves twice.
  for (const { fromRowId, toRowId } of moves) {
    const stored = drafts.get(fromRowId);
    const draft = stored === undefined ? null : parseDraft(fromRowId, stored);
    if (!draft || drafts.has(toRowId)) continue;
    const moved = retarget(draft, toRowId);
    await tx
      .update(s.reviewDrafts)
      .set({ transactionId: toRowId, draft: moved })
      .where(and(eq(s.reviewDrafts.userId, userId), eq(s.reviewDrafts.transactionId, fromRowId)));
    drafts.delete(fromRowId);
    drafts.set(toRowId, moved);
  }
}
