"use client";

/**
 * The screens' window onto your saved data. It holds the latest `readTab`
 * (rows with labels, To review, totals, all computed on the server by the
 * ledger) and sends every change through PR 4's server actions: the one
 * write path, which checks it, saves it and writes history. After a change
 * it reads everything again, so the screens always show what was saved
 * (To review's next card waits for that read, so it's never worked out
 * from a ledger the last save already changed).
 */
import { createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import { rowVersion, sameDraft, type Draft, type DraftView } from "@/lib/labels/drafts";
import * as actions from "@/lib/server/labels/actions";
import type { ConfirmRun } from "@/lib/server/labels/drafts";
import type { TabView } from "@/lib/server/labels/read";
import type { ChangeResult, HistoryEntry } from "@/lib/server/labels/write-path";

import { failed } from "./failed";

export type { ChangeResult, ConfirmRun, HistoryEntry };

/** A change's result, as the screens see it. */
export type SavedResult = ChangeResult;

/** The server action for each kind of change the screens make. */
const actionFor: { [K in ChangeKind]?: (input: Omit<Extract<Change, { kind: K }>, "kind">) => Promise<ChangeResult> } = {
  setType: actions.setType,
  setCategory: actions.setCategory,
  setNote: actions.setNote,
  review: actions.review,
  splitEven: actions.splitEven,
  splitCustom: actions.splitCustom,
  justMe: actions.justMe,
  notMine: actions.notMine,
  link: actions.link,
  notPayback: actions.notPayback,
  paidBackFor: actions.paidBackFor,
  refund: actions.refund,
  paidInCash: actions.paidInCash,
  onMe: actions.onMe,
  pairTransfer: actions.pairTransfer,
  unpair: actions.unpair,
  pickTie: actions.pickTie,
  createPerson: actions.createPerson,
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
  /** How many changes are on their way to the server. */
  getSaving(): number;
  /** A fresh read of everything from the server (a new server render): it replaces the view, with the drafts still on their way laid over. */
  replace(view: TabView): void;
  /** Changes and draft saves on their way: a background refresh waits until there are none. */
  getPending(): number;
  subscribe(listener: () => void): () => void;
  change(change: Change): Promise<SavedResult>;
  /** Which dropped pending row a posted row replaced (E4): its labels move there. */
  pickPending(choice: { postedRowId: string; pendingRowId: string }): Promise<SavedResult>;
  undo(entryId: string): Promise<SavedResult>;
  history(rowId?: string): Promise<HistoryEntry[]>;
  /**
   * To review's drafts. Saving or clearing one shows at once (nothing that counts reads drafts, so there's
   * nothing to wait for) and goes to the server in the background, in order; a refusal puts the draft back
   * as the server has it and says why.
   */
  saveDraft(rowId: string, draft: Draft): Promise<{ ok: true } | { ok: false; error: string }>;
  clearDraft(rowId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** What confirming these drafts would do, planned and checked on the server; nothing is written. */
  previewConfirm(rowIds: string[]): Promise<ConfirmRun>;
  /** Confirm: the drafts through the one write path in one batch; then everything is read again. */
  confirm(rowIds: string[]): Promise<ConfirmRun | { failed: string }>;
}

export function createServerStore(initial: TabView): TabStore {
  /**
   * Drafts on screen are the server's, with your saves and clears still on their way laid over them (the
   * newest per row). When one comes back, it leaves the overlay: a saved draft is the server's now, a refused
   * one never was, so the screen shows exactly what the server holds. One that never came back (the network)
   * is read again from the server, not guessed.
   */
  let server = new Map(initial.drafts.map((d) => [d.rowId, d]));
  const pending = new Map<string, { seq: number; draft: Draft | null }>();
  let seqs = 0;
  // Draft saves and clears on their way (several can be for one row).
  let inflight = 0;
  const overlay = (drafts: Map<string, DraftView>): DraftView[] => [
    ...[...drafts.values()].filter((d) => !pending.has(d.rowId)),
    ...[...pending.entries()].flatMap(([rowId, p]): DraftView[] => (p.draft ? [{ rowId, draft: p.draft, status: "ready", why: null }] : [])),
  ];
  /** A view read from the server, with what's still on its way on top. */
  const withPending = (read: TabView): TabView => {
    server = new Map(read.drafts.map((d) => [d.rowId, d]));
    return pending.size ? { ...read, drafts: overlay(server) } : read;
  };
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
    view = withPending(await actions.readTab());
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
  // Draft saves go one after another, so the last one you made is the one the server keeps.
  let draftQueue: Promise<unknown> = Promise.resolve();
  const inOrder = <T,>(send: () => Promise<T>): Promise<T> => {
    const run = draftQueue.then(send, send);
    draftQueue = run.catch(() => undefined);
    return run;
  };
  /** One draft save or clear: on screen at once, then the server's answer (or, when none came back, a fresh read). */
  const draftOp = async <R extends { ok: true } | { ok: false; error: string }>(
    rowId: string,
    draft: Draft | null,
    send: () => Promise<R>,
    took: (result: R) => void,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const seq = ++seqs;
    inflight += 1;
    pending.set(rowId, { seq, draft });
    view = { ...view, drafts: overlay(server) };
    notify();
    let result: R;
    try {
      result = await inOrder(send);
    } catch {
      inflight -= 1;
      // What the server did is unknown: read it back, and the answer is what it holds. If that fails too (signed
      // out, offline), the screen keeps the drafts the server last confirmed and says why; nothing counted either
      // way, so there's nothing to reload for.
      if (pending.get(rowId)?.seq === seq) pending.delete(rowId);
      try {
        await load();
        const held = server.get(rowId);
        const landed = draft === null ? !held : !!held && sameDraft(held.draft, draft);
        if (landed) return { ok: true };
      } catch {
        view = { ...view, drafts: overlay(server) };
        notify();
      }
      const why = await failed();
      return { ok: false, error: why.ok ? "" : why.error };
    }
    inflight -= 1;
    took(result);
    const outcome: { ok: true } | { ok: false; error: string } = result.ok ? { ok: true } : { ok: false, error: result.error };
    if (pending.get(rowId)?.seq === seq) pending.delete(rowId);
    view = { ...view, drafts: overlay(server) };
    notify();
    return outcome;
  };
  return {
    getView: () => view,
    getVersion: () => version,
    getStale: () => savedSeq > loadedSeq && lastLoadFailed,
    getSaving: () => saving,
    getPending: () => saving + inflight,
    replace(read) {
      view = withPending(read);
      loadedSeq = savedSeq;
      lastLoadFailed = false;
      version += 1;
      notify();
    },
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
    pickPending: (choice) => settle(() => actions.pickPending(choice)),
    undo: (entryId) => settle(() => actions.undo(entryId)),
    history: (rowId) => actions.history(rowId),
    async saveDraft(rowId, draft) {
      const row = view.rows.find((r) => r.row.id === rowId)?.row;
      if (!row) return { ok: false, error: "That row isn't here" };
      // The row as this screen shows it: a change made somewhere else since asks you to look again.
      const seen = { version: rowVersion(view.state, rowId), amount: row.amount };
      const result = await draftOp(rowId, draft, () => actions.saveDraft({ rowId, draft, seen }), (r) => {
        // The server keeps drafts in the order they were last saved: this one goes last.
        if (r.ok) {
          server.delete(rowId);
          server.set(rowId, r.draft);
        }
      });
      return result.ok ? { ok: true } : result;
    },
    async clearDraft(rowId) {
      const result = await draftOp(rowId, null, () => actions.clearDraft(rowId), (r) => {
        if (r.ok) server.delete(rowId);
      });
      return result.ok ? { ok: true } : result;
    },
    previewConfirm: (rowIds) => inOrder(() => actions.previewConfirm(rowIds)),
    async confirm(rowIds) {
      saving += 1;
      notify();
      try {
        let run: ConfirmRun;
        try {
          run = await inOrder(() => actions.confirm(rowIds));
        } catch {
          const why = await failed();
          return { failed: why.ok ? "" : why.error };
        }
        if (run.entries.length > 0 || run.confirmed.length > 0) {
          savedSeq += 1;
          try {
            await load();
          } catch {
            try {
              await load();
            } catch {
              lastLoadFailed = true;
              notify();
            }
          }
        }
        return run;
      } finally {
        saving -= 1;
        notify();
      }
    },
  };
}

const StoreContext = createContext<TabStore | null>(null);

/**
 * `initial` is the layout's own `readTab`, new on every server render (a full load, or
 * `router.refresh()` after Accounts connects or disconnects, or a sync). Each new one is read
 * into the same store (`replace`), so the screens never keep rows the server no longer has,
 * and a draft save still on its way (or its reply) is never lost to a fresh store.
 */
export function TabProvider({ initial, children }: { initial: TabView; children: React.ReactNode }) {
  // One store for the page's life: a new server render (router.refresh) is read into it, keeping the drafts still on their way.
  const [store] = useState(() => createServerStore(initial));
  const first = useRef(initial);
  useLayoutEffect(() => {
    if (first.current === initial) return;
    first.current = initial;
    store.replace(initial);
  }, [store, initial]);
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
