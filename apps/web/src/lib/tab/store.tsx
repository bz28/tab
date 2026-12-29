"use client";

/**
 * The screens' window onto your saved data. It holds the latest `readTab`
 * (rows with labels, To review, totals, all computed on the server by the
 * ledger) and sends every change through PR 4's server actions: the one
 * write path, which checks it, saves it and writes history. After a change
 * it reads everything again, so the screens always show what was saved.
 * ✓ Looks right shows at once (optimistic) and rolls back if the save fails.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import * as actions from "@/lib/server/labels/actions";
import type { TabView } from "@/lib/server/labels/read";
import type { ChangeResult, HistoryEntry } from "@/lib/server/labels/write-path";

import { failed } from "./failed";

export type { ChangeResult, HistoryEntry };

/** A change's result, as the screens see it. */
export type SavedResult = ChangeResult;

/** The server action for each kind of change the screens make. */
const actionFor: { [K in ChangeKind]?: (input: Omit<Extract<Change, { kind: K }>, "kind">) => Promise<ChangeResult> } = {
  setType: actions.setType,
  setCategory: actions.setCategory,
  setNote: actions.setNote,
  review: actions.review,
  pickTie: actions.pickTie,
  createCategory: actions.createCategory,
  renameCategory: actions.renameCategory,
  setParent: actions.setParent,
  setColor: actions.setColor,
  archiveCategory: actions.archiveCategory,
  mergeCategory: actions.mergeCategory,
  mapBankCategory: actions.mapBankCategory,
};

export interface TabStore {
  getView(): TabView;
  /** Bumps after every saved change, so lists that read history read it again. */
  getVersion(): number;
  /** A saved change hasn't been loaded back and the last load failed: the screens may be behind until a reload. */
  getStale(): boolean;
  /** How many changes are on their way to the server (one shown optimistically counts until it's saved or rolled back). */
  getSaving(): number;
  subscribe(listener: () => void): () => void;
  change(change: Change): Promise<SavedResult>;
  /** Which dropped pending row a posted row replaced (E4): its labels move there. */
  pickPending(choice: { postedRowId: string; pendingRowId: string }): Promise<SavedResult>;
  undo(entryId: string): Promise<SavedResult>;
  history(rowId?: string): Promise<HistoryEntry[]>;
}

/**
 * What a change looks like before the server answers, for the changes made
 * over and over (✓ Looks right): the row leaves To review at once. The real
 * view replaces it when it loads; on an error the row comes back (rollback).
 */
function optimistic(change: Change): ((view: TabView) => TabView) | null {
  if (change.kind !== "review") return null;
  const { rowId } = change;
  return (view) => ({
    ...view,
    rows: view.rows.map((v) => (v.row.id === rowId && !v.tie && !v.pendingPick ? { ...v, reviewed: true, toReview: false } : v)),
    toReview: view.toReview.filter((id) => id !== rowId || !!view.ties[id] || !!view.pendingPicks[id]),
  });
}

export function createServerStore(initial: TabView): TabStore {
  let saved = initial;
  // Changes on their way to the server, shown on top of the saved view until they settle.
  const overlays = new Map<number, (view: TabView) => TabView>();
  // Overlays whose change saved but wasn't loaded back yet, with the save's number: the next load that
  // reflects that save drops them, so they never hide what the server says later (an Undo, say).
  const savedOverlays = new Map<number, number>();
  let nextOverlay = 0;
  let view = initial;
  const recompute = () => {
    view = [...overlays.values()].reduce((v, apply) => apply(v), saved);
  };
  let version = 0;
  // The reload notice has one rule: a save hasn't been loaded back yet, and the last load failed.
  let savedSeq = 0; // bumped each time a change saves
  let loadedSeq = 0; // the savedSeq the newest successful load reflects
  let lastLoadFailed = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const load = async () => {
    const reflects = savedSeq;
    saved = await actions.readTab();
    for (const [id, seq] of savedOverlays) {
      if (seq > reflects) continue;
      savedOverlays.delete(id);
      overlays.delete(id);
    }
    recompute();
    loadedSeq = Math.max(loadedSeq, reflects);
    lastLoadFailed = false;
    version += 1;
    notify();
  };
  let saving = 0;
  const settle = async (send: () => Promise<ChangeResult>): Promise<SavedResult> => {
    saving += 1;
    notify();
    try {
      return await save(send);
    } finally {
      saving -= 1;
      notify();
    }
  };
  const save = async (send: () => Promise<ChangeResult>): Promise<SavedResult> => {
    let result: ChangeResult;
    try {
      result = await send();
    } catch {
      return failed();
    }
    if (!result.ok || !result.entry) return result;
    savedSeq += 1;
    // Saved; the change stands whatever happens next. Load it back, trying twice;
    // only when both fail is the load "failed" (the notice follows the counters).
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await load();
        return result;
      } catch {
        // try once more
      }
    }
    lastLoadFailed = true;
    notify();
    return result;
  };
  return {
    getView: () => view,
    getVersion: () => version,
    getStale: () => savedSeq > loadedSeq && lastLoadFailed,
    getSaving: () => saving,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change(change) {
      const { kind, ...input } = change;
      const action = actionFor[kind] as ((input: unknown) => Promise<ChangeResult>) | undefined;
      if (!action) return Promise.resolve({ ok: false, error: "The screens can't make that change yet" });
      const apply = optimistic(change);
      if (!apply) return settle(() => action(input));
      const id = nextOverlay++;
      overlays.set(id, apply);
      recompute();
      notify();
      return settle(() => action(input)).then((result) => {
        // Not saved: the overlay goes, and the row is back (rollback). Saved and loaded back: the
        // saved view has it now. Saved but not loaded back: it stays, as saved, until the next load reflects it.
        if (!result.ok || !lastLoadFailed) {
          overlays.delete(id);
          recompute();
          notify();
        } else {
          savedOverlays.set(id, savedSeq);
        }
        return result;
      });
    },
    pickPending: (choice) => settle(() => actions.pickPending(choice)),
    undo: (entryId) => settle(() => actions.undo(entryId)),
    history: (rowId) => actions.history(rowId),
  };
}

const StoreContext = createContext<TabStore | null>(null);

/**
 * `initial` is the layout's own `readTab`, new on every server render (a full load, or
 * `router.refresh()` after Accounts connects or disconnects). A new one starts a new store
 * on that data, so the screens never keep rows the server no longer has.
 */
export function TabProvider({ initial, children }: { initial: TabView; children: React.ReactNode }) {
  const store = useMemo(() => createServerStore(initial), [initial]);
  const stale = useSyncExternalStore(store.subscribe, store.getStale, store.getStale);
  return (
    <StoreContext.Provider value={store}>
      <StaleNotice stale={stale} />
      {children}
    </StoreContext.Provider>
  );
}

/** Shown on every screen when a saved change couldn't be read back: the screen may be behind. */
export function StaleNotice({ stale }: { stale: boolean }) {
  if (!stale) return null;
  return (
    <div
      role="status"
      data-testid="stale-notice"
      className="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg"
    >
      <span>Saved. Reload to see it.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="tap h-10 rounded-md px-3 font-medium text-link hover:bg-accent"
      >
        Reload
      </button>
    </div>
  );
}

export function useTabStore(): TabStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useTabStore needs a <TabProvider> above it");
  return store;
}

export function useTabView(): TabView {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getView, store.getView);
}

/** True while a change is on its way to the server. */
export function useTabSaving(): boolean {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getSaving, store.getSaving) > 0;
}

export function useTabVersion(): number {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
}
