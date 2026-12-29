"use client";

/**
 * The screens' window onto your saved data. It holds the latest `readTab`
 * (rows with labels, To review, totals, all computed on the server by the
 * ledger) and sends every change through PR 4's server actions: the one
 * write path, which checks it, saves it and writes history. After a change
 * it reads everything again, so the screens always show what was saved.
 */
import { createContext, useContext, useState, useSyncExternalStore } from "react";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import * as actions from "@/lib/server/labels/actions";
import type { TabView } from "@/lib/server/labels/read";
import type { ChangeResult, HistoryEntry } from "@/lib/server/labels/write-path";

export type { ChangeResult, HistoryEntry };

/** The server action for each kind of change the screens make. */
const actionFor: { [K in ChangeKind]?: (input: Omit<Extract<Change, { kind: K }>, "kind">) => Promise<ChangeResult> } = {
  setType: actions.setType,
  setCategory: actions.setCategory,
  setNote: actions.setNote,
  review: actions.review,
  pairTransfer: actions.pairTransfer,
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
  subscribe(listener: () => void): () => void;
  change(change: Change): Promise<ChangeResult>;
  undo(entryId: string): Promise<ChangeResult>;
  history(rowId?: string): Promise<HistoryEntry[]>;
}

const failed = (error: unknown): ChangeResult => ({
  ok: false,
  error: error instanceof Error && error.message === "Sign in first" ? "Sign in again to save that" : "That couldn't be saved. Try again",
});

export function createServerStore(initial: TabView): TabStore {
  let view = initial;
  let version = 0;
  const listeners = new Set<() => void>();
  const refresh = async () => {
    view = await actions.readTab();
    version += 1;
    for (const listener of listeners) listener();
  };
  const settle = async (send: () => Promise<ChangeResult>): Promise<ChangeResult> => {
    try {
      const result = await send();
      if (result.ok && result.entry) await refresh();
      return result;
    } catch (error) {
      return failed(error);
    }
  };
  return {
    getView: () => view,
    getVersion: () => version,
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

export function TabProvider({ initial, children }: { initial: TabView; children: React.ReactNode }) {
  const [store] = useState(() => createServerStore(initial));
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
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
