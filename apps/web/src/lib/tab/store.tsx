"use client";

/**
 * The screens' window onto your saved data. It holds the latest `readTab`
 * (rows with labels, To review, totals, all computed on the server by the
 * ledger) and sends every change through PR 4's server actions: the one
 * write path, which checks it, saves it and writes history. After a change
 * it reads everything again, so the screens always show what was saved.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import * as actions from "@/lib/server/labels/actions";
import type { TabView } from "@/lib/server/labels/read";
import type { ChangeResult, HistoryEntry } from "@/lib/server/labels/write-path";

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
  // The Split, Link and share sheets (PR 9)
  splitEven: actions.splitEven,
  splitCustom: actions.splitCustom,
  justMe: actions.justMe,
  notMine: actions.notMine,
  removePerson: actions.removePerson,
  createPerson: actions.createPerson,
  link: actions.link,
  linkToPerson: actions.linkToPerson,
  unlink: actions.unlink,
  paidInCash: actions.paidInCash,
  onMe: actions.onMe,
  unsettle: actions.unsettle,
  setRestIsIncome: actions.setRestIsIncome,
  notPayback: actions.notPayback,
};

export interface TabStore {
  getView(): TabView;
  /** Bumps after every saved change, so lists that read history read it again. */
  getVersion(): number;
  /** A saved change hasn't been loaded back and the last load failed: the screens may be behind until a reload. */
  getStale(): boolean;
  subscribe(listener: () => void): () => void;
  change(change: Change): Promise<SavedResult>;
  undo(entryId: string): Promise<SavedResult>;
  history(rowId?: string): Promise<HistoryEntry[]>;
}

/**
 * Why an action failed, in words. A production build hides a server error's
 * message, so a signed-out session is told apart by asking for the session.
 */
async function failed(): Promise<ChangeResult> {
  const session: unknown = await fetch("/api/auth/get-session", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : undefined))
    .catch(() => undefined);
  return { ok: false, error: session === null ? "Sign in again to save that" : "That couldn't be saved. Try again" };
}

export function createServerStore(initial: TabView): TabStore {
  let view = initial;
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
    view = await actions.readTab();
    loadedSeq = Math.max(loadedSeq, reflects);
    lastLoadFailed = false;
    version += 1;
    notify();
  };
  const settle = async (send: () => Promise<ChangeResult>): Promise<SavedResult> => {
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
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change(change) {
      const { kind, ...input } = change;
      const action = actionFor[kind] as ((input: unknown) => Promise<ChangeResult>) | undefined;
      if (!action) return Promise.resolve({ ok: false, error: "The screens can't make that change yet" });
      return settle(() => action(input));
    },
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
        className="h-10 rounded-md px-3 font-medium text-primary hover:bg-accent"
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

export function useTabVersion(): number {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
}
