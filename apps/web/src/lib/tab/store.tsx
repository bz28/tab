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
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import { rowVersion, sameDraft, type Draft, type DraftView, type Seen } from "@/lib/labels/drafts";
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
  addRow: actions.addRow,
  editRow: actions.editRow,
  deleteRow: actions.deleteRow,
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
  saveDraft(rowId: string, draft: Draft, seen?: Seen): Promise<{ ok: true } | { ok: false; error: string }>;
  clearDraft(rowId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** What confirming these drafts would do, planned and checked on the server; nothing is written. */
  previewConfirm(rowIds: string[]): Promise<ConfirmRun>;
  /** Save: the drafts through the one write path in one batch; then everything is read again. */
  confirm(rowIds: string[]): Promise<ConfirmRun | { failed: string }>;
  /** Save's Undo: the entries that Save wrote, undone together, and those answers back as drafts; then everything is read again. */
  undoSave(entries: string[], drafts: { rowId: string; draft: Draft }[]): Promise<{ ok: true; restored: number } | { ok: false; error: string }>;
}

export function createServerStore(initial: TabView): TabStore {
  /**
   * Drafts, in one model. Every server call that touches them (a save, a clear, a read of them, Confirm) goes
   * through one queue, one at a time, in order (`inOrder`), so each sees every write before it. The screen shows
   * the server's drafts (`server`, taken only from replies in that queue) with the writes still in the queue
   * applied in order: when a write comes back it leaves the queue, and a saved draft is the server's copy now, a
   * refused one never was. A full read of everything (a change read back, a new server render) never sets the
   * drafts, since when it was read against the writes isn't known: it puts a read of the drafts on the queue, after
   * every write, instead. A write or Confirm whose reply was lost is settled the same way.
   */
  let server = new Map(initial.drafts.map((d) => [d.rowId, d]));
  type DraftWrite = { rowId: string; draft: Draft | null; seen?: Seen };
  const queued: DraftWrite[] = [];
  const shownDrafts = (): DraftView[] => {
    const shown = new Map(server);
    for (const w of queued) {
      shown.delete(w.rowId);
      if (w.draft && w.seen) shown.set(w.rowId, { rowId: w.rowId, draft: w.draft, seen: w.seen, status: "ready", why: null });
    }
    return [...shown.values()];
  };
  const showDrafts = () => {
    view = { ...view, drafts: shownDrafts() };
    notify();
  };
  /** A full read from the server: everything but the drafts, which are read again through the queue. */
  const take = (read: TabView): TabView => {
    void readDraftsAgain();
    return { ...read, drafts: shownDrafts() };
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
    view = take(await actions.readTab());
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
    // Saved; the change stands whatever happens next.
    await loadBack(true);
    return result;
  };
  /**
   * Reads everything back, trying twice: the one rule for every read-back. Only after something was saved
   * (`saved`) does a read that fails both times bring the Reload notice ("Saved. Reload to see it."): a read
   * after an answer that never came is just tried, never taken as proof of a save.
   */
  const loadBack = async (saved: boolean) => {
    if (saved) savedSeq += 1;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await load();
        return;
      } catch {
        // try once more
      }
    }
    if (saved) {
      lastLoadFailed = true;
      notify();
    }
  };
  // Draft saves go one after another, so the last one you made is the one the server keeps.
  let draftQueue: Promise<unknown> = Promise.resolve();
  const inOrder = <T,>(send: () => Promise<T>): Promise<T> => {
    const run = draftQueue.then(send, send);
    draftQueue = run.catch(() => undefined);
    return run;
  };
  /** Reads the server's drafts again, through the queue (so after every write before it). */
  /** True when the read came back; when it couldn't (signed out, offline), the screen keeps the drafts the server last confirmed. */
  const readDraftsAgain = async (): Promise<boolean> => {
    try {
      const fresh = await inOrder(() => actions.readDrafts());
      server = new Map(fresh.map((d) => [d.rowId, d]));
      showDrafts();
      return true;
    } catch {
      return false;
    }
  };
  /** One draft save or clear: on screen at once, then through the queue; the answer is the server's. */
  const write = async <R extends { ok: true; draft?: DraftView } | { ok: false; error: string }>(w: DraftWrite, send: () => Promise<R>): Promise<{ ok: true } | { ok: false; error: string }> => {
    queued.push(w);
    showDrafts();
    let result: R | null = null;
    try {
      result = await inOrder(send);
    } catch {
      result = null;
    }
    queued.splice(queued.indexOf(w), 1);
    // A later answer for this row is already on its way: this one's outcome is replaced on purpose.
    const replaced = queued.some((q) => q.rowId === w.rowId);
    if (result?.ok) {
      // The server keeps drafts in the order they were last saved: this one goes last.
      server.delete(w.rowId);
      if (result.draft) server.set(w.rowId, result.draft);
      showDrafts();
      return { ok: true };
    }
    showDrafts();
    if (result) return { ok: false, error: result.error };
    if (replaced) return { ok: true };
    // The reply was lost: what the server holds is the answer.
    await readDraftsAgain();
    const held = server.get(w.rowId);
    if (w.draft ? !!held && sameDraft(held.draft, w.draft) : !held) return { ok: true };
    const why = await failed();
    return { ok: false, error: why.ok ? "" : why.error };
  };
  return {
    getView: () => view,
    getVersion: () => version,
    getStale: () => savedSeq > loadedSeq && lastLoadFailed,
    getSaving: () => saving,
    getPending: () => saving + queued.length,
    replace(read) {
      view = take(read);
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
    saveDraft(rowId, draft, given) {
      const row = view.rows.find((r) => r.row.id === rowId)?.row;
      if (!row) return Promise.resolve({ ok: false, error: "That row isn't here" });
      // The row as this screen shows it (or, putting a draft back, as it was answered): a change made somewhere else since asks you to look again.
      const seen = given ?? { version: rowVersion(view.state, rowId), amount: row.amount };
      return write({ rowId, draft, seen }, () => actions.saveDraft({ rowId, draft, seen }));
    },
    clearDraft: (rowId) => write({ rowId, draft: null }, () => actions.clearDraft(rowId)),
    previewConfirm: (rowIds) => inOrder(() => actions.previewConfirm(rowIds)),
    async undoSave(entries, drafts) {
      saving += 1;
      notify();
      try {
        let result: Awaited<ReturnType<typeof actions.undoSave>>;
        try {
          // Through the queue: it writes drafts, so it goes after every draft write before it.
          result = await inOrder(() => actions.undoSave({ entries, drafts }));
        } catch {
          // The reply was lost: what the server holds is the answer, read back the same way.
          await readDraftsAgain();
          await loadBack(false);
          return { ok: false, error: "Tab didn't hear back from Undo. Each payment's history says what's saved." };
        }
        if (!result.ok) return result;
        await readDraftsAgain();
        await loadBack(true);
        // How many answers are back, not saved yet: the server's count, never what was asked.
        return { ok: true, restored: result.restored.length };
      } finally {
        saving -= 1;
        notify();
      }
    },
    async confirm(rowIds) {
      saving += 1;
      notify();
      try {
        let run: ConfirmRun;
        try {
          run = await inOrder(() => actions.confirm(rowIds));
        } catch {
          // The reply was lost. What Confirm did can't be told from which drafts are gone (a draft it dropped, or
          // one the sync moved, is gone too), so the screen reads back what's true and says so, without guessing.
          if (!(await readDraftsAgain())) {
            return { failed: "Tab didn't hear back from Confirm, and can't check right now. Reload to see what was saved." };
          }
          // Confirm deletes what it confirms in one transaction: every asked draft still there means nothing landed.
          if (rowIds.every((id) => server.has(id))) {
            const why = await failed();
            return { failed: why.ok ? "" : why.error };
          }
          await loadBack(false);
          return { failed: "Tab didn't hear back from Confirm. The drafts here are the ones still waiting; each payment's history says what happened to the rest." };
        }
        // The reply is a reply in the queue: the drafts it confirmed are gone on the server, in the same transaction.
        for (const id of run.confirmed) server.delete(id);
        showDrafts();
        // Nothing confirmed (the drafts were gone already, or all refused): read them again, so the screen is the server's.
        if (run.confirmed.length === 0) void readDraftsAgain();
        if (run.entries.length > 0 || run.confirmed.length > 0) await loadBack(true);
        return run;
      } finally {
        saving -= 1;
        notify();
      }
    },
  };
}

/**
 * Save's Undo, the one rule for every Save (the summary's, a payment's own screen): when the Save wrote history
 * entries, a way to undo them all and put those answers back, not saved yet; when it wrote none (an answer that
 * changed nothing still saves, and its draft goes), no Undo, since there is nothing to put back.
 */
export function undoOfSave(store: TabStore, run: ConfirmRun, drafts: { rowId: string; draft: Draft }[]): (() => ReturnType<TabStore["undoSave"]>) | undefined {
  const entries = run.entries.map((e) => e.id);
  const saved = drafts.filter((d) => run.confirmed.includes(d.rowId));
  return entries.length > 0 ? () => store.undoSave(entries, saved) : undefined;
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
  // A change or an answer still on its way to the server would be lost by closing the tab or reloading, on any screen
  // (answers are saved and discarded on a payment's own screen too): the browser asks first.
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (store.getPending() > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [store]);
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
