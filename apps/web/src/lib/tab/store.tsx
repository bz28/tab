"use client";

/**
 * The screens' store: the state, kept in memory in the browser for now.
 * Screens only use the `TabStore` interface, so PR 4 replaces this with
 * calls to the server (and the database) without touching a screen.
 * Every change goes through `applyChange`, the one write path.
 */
import { createContext, useContext, useState, useSyncExternalStore } from "react";

import { sampleState } from "./sample";
import { applyChange, undo, type Change, type HistoryEntry, type TabState } from "./state";

export type ChangeResult = { ok: true; entry: HistoryEntry | null } | { ok: false; error: string };

export interface TabStore {
  getState(): TabState;
  subscribe(listener: () => void): () => void;
  /** A change you made. */
  change(change: Change): ChangeResult;
  undo(entryId: string): ChangeResult;
  /** A new id for something you create (a category). */
  newId(prefix: string): string;
}

export function createMemoryStore(initial: TabState, now: () => string = () => new Date().toISOString()): TabStore {
  let state = initial;
  let counter = 0;
  const listeners = new Set<() => void>();
  const nextId = (prefix: string) => `${prefix}-${state.history.length}-${++counter}`;
  const meta = () => ({ who: "user" as const, at: now(), id: nextId("h") });
  const settle = (outcome: ReturnType<typeof applyChange>): ChangeResult => {
    if (!outcome.ok) return outcome;
    if (outcome.state !== state) {
      state = outcome.state;
      for (const listener of listeners) listener();
    }
    return { ok: true, entry: outcome.entry };
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change: (change) => settle(applyChange(state, change, meta())),
    undo: (entryId) => settle(undo(state, entryId, meta())),
    newId: nextId,
  };
}

const StoreContext = createContext<TabStore | null>(null);

export function TabProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(() => createMemoryStore(sampleState()));
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useTabStore(): TabStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useTabStore needs a <TabProvider> above it");
  return store;
}

export function useTabState(): TabState {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
