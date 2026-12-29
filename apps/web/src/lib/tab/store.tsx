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

/** A saved change; `note` says when the screen couldn't show it yet. */
export type SavedResult = ChangeResult & { note?: string };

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
  const listeners = new Set<() => void>();
  const refresh = async () => {
    view = await actions.readTab();
    version += 1;
    for (const listener of listeners) listener();
  };
  const settle = async (send: () => Promise<ChangeResult>): Promise<SavedResult> => {
    let result: ChangeResult;
    try {
      result = await send();
    } catch {
      return failed();
    }
    if (!result.ok || !result.entry) return result;
    // Saved. Reading it back is separate: if that fails, the change still stands.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await refresh();
        return result;
      } catch {
        // try once more
      }
    }
    return { ...result, note: "Saved. Reload to see it." };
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
