"use client";

/**
 * The screens' window onto your saved data. It holds the screen's view (`TabView`: the rows on screen and what their
 * numbers read, To review's queue and drafts, and the screen's own numbers, all worked out on the server by the
 * ledger, never your whole history) and sends every change through PR 4's server actions: the one write path, which
 * checks it, saves it and writes history. After a change it reads the screen on screen again (its `ScreenKey`), so
 * the screens always show what was saved and only what's shown is read (To review's next card waits for that read, so
 * it's never worked out from a ledger the last save already changed).
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import { rowVersion, sameDraft, type Draft, type DraftView, type Seen } from "@/lib/labels/drafts";
import * as actions from "@/lib/server/labels/actions";
import { mergeSlices } from "@/lib/labels/slice";
import type { ConfirmRun } from "@/lib/server/labels/drafts";
import type { ChangeResult, HistoryEntry } from "@/lib/server/labels/write-path";

import { failed } from "./failed";
import { onPage, sameScreen, type HistoryAsk, type MoneyInLists, type ScreenKey, type ShownEntry, type ShownHistory, type TabView } from "./screen";

export type { ChangeResult, ConfirmRun, HistoryEntry, ShownEntry, ShownHistory };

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
  /**
   * A page's own read of its screen (a server render, or a new screen navigated to): it becomes the view, with the
   * drafts still on their way laid over, and its key is what the store reads again after a change.
   */
  show(view: TabView): void;
  /** Whether this read was shown (`show`) and its screen is still the store's: then the store's view is newer or the same. */
  hasShown(view: TabView): boolean;
  /**
   * The screen on screen now shows something else (Activity's filters changed): read it, and show it once it's here.
   * If that read fails, `getScreenFailed` says so until a read of it works, and asking for the same screen again
   * reads it again (Try again).
   */
  setScreen(key: ScreenKey): Promise<void>;
  /** The screen asked for last (`setScreen`) couldn't be read, and what's shown is still the screen before it. */
  getScreenFailed(): boolean;
  /** Activity's next page, after the rows drawn so far, added to the view. False when there's nothing more, or it couldn't be read. */
  more(): Promise<boolean>;
  /** The lists a money-in card picks from, as saved: read once per saved change, when one is on screen. */
  moneyIn(): Promise<MoneyInLists>;
  /** Bumps after every saved change, so lists that read history read it again. */
  getVersion(): number;
  /** A save of yours hasn't been loaded back and the last load failed (never a render the screen didn't show: `getStaleWords` says that one). */
  getStale(): boolean;
  /** What the reload notice says: a save of yours not read back, or a change the screen didn't show yet; null when there's none. */
  getStaleWords(): string | null;
  /** How many changes are on their way to the server. */
  getSaving(): number;
  /**
   * The layout's read from a new server render (To review's queue and drafts, what every screen counts): laid over
   * the view, rows it holds as it read them, keeping the screen's own. The page's read of its screen comes with it.
   */
  replace(view: TabView): void;
  /** Changes and draft saves on their way: a background refresh waits until there are none. */
  getPending(): number;
  /**
   * Writes the server hasn't answered yet: all that closing the tab could lose. A write it answered is kept, even
   * while the screen is still read back after it (that read can take seconds on a long history), and drafts live on
   * the server, so only these make the browser ask before you leave.
   */
  getUnanswered(): number;
  subscribe(listener: () => void): () => void;
  change(change: Change): Promise<SavedResult>;
  /** Which dropped pending row a posted row replaced (E4): its labels move there. */
  pickPending(choice: { postedRowId: string; pendingRowId: string }): Promise<SavedResult>;
  undo(entryId: string): Promise<SavedResult>;
  /** A row's history, or your categories' recent changes, each with whether Undo works on it now (worked out on the server). */
  history(ask: HistoryAsk): Promise<ShownHistory>;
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

/**
 * The layout's read (`shell`: To review's queue and drafts, read in the same server render as the page's own) laid
 * over a screen's view: what every screen counts is the layout's, and the rows it holds are as it read them; the
 * screen's own rows and numbers stay.
 */
export function overShell(view: TabView, shell: TabView): TabView {
  const place = { ...view.place, ...shell.place };
  return {
    ...view,
    state: mergeSlices(view.state, shell.state, (id) => place[id] ?? 0),
    rows: [...view.rows.filter((r) => !shell.rows.some((n) => n.row.id === r.row.id)), ...shell.rows].sort((a, b) => (place[a.row.id] ?? 0) - (place[b.row.id] ?? 0)),
    place,
    anyRows: shell.anyRows,
    toReview: shell.toReview,
    ties: shell.ties,
    pendingPicks: shell.pendingPicks,
    venmoHandles: shell.venmoHandles,
    owedToYou: shell.owedToYou,
    suggestions: { ...view.suggestions, ...shell.suggestions },
    likely: { ...view.likely, ...shell.likely },
    drafts: shell.drafts,
  };
}

/** Whether a view already shows everything `key` asks for: the same list, no more rows than it has drawn, the row beside it here. */
function holds(view: TabView, key: ScreenKey): boolean {
  const page = view.activity;
  if (key.screen !== "activity" || view.key.screen !== "activity" || !page || page.query !== key.query) return false;
  if (key.rows > Math.max(page.ids.length, view.key.rows) && page.ids.length < page.count) return false;
  return !key.beside || view.rows.some((r) => r.row.id === key.beside);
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
  /** A read from the server: everything but the drafts, which are read again through the queue. */
  const take = (read: TabView): TabView => {
    void readDraftsAgain();
    return { ...read, drafts: shownDrafts() };
  };
  let view = initial;
  // The screen on screen: what a read after a change reads. A reply for another screen is never shown.
  let key: ScreenKey = initial.key;
  // The screen whose read failed (offline, a server error): asking for it again reads it again.
  let failedKey: ScreenKey | null = null;
  // Each screen asked for, counted: only the newest ask's failure says the screen failed (an older read of the same
  // screen failing while a newer one is on its way says nothing).
  let asks = 0;
  let version = 0;
  // The reload notice has one rule: a save hasn't been loaded back yet, and the last load failed.
  let savedSeq = 0; // bumped each time a change saves
  let loadedSeq = 0; // the savedSeq the newest successful load reflects
  let lastLoadFailed = false;
  // The newest savedSeq a save of yours made (the rest: a server render the screen didn't show, `show`).
  let lastSaveSeq = 0;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const load = async () => {
    const reflects = savedSeq;
    const asked = key;
    const read = await actions.readScreen(asked);
    // Another screen came on while this was read: its own read is what it shows (and it reflects this change too).
    if (sameScreen(asked, key)) view = take(read);
    loadedSeq = Math.max(loadedSeq, reflects);
    lastLoadFailed = false;
    version += 1;
    notify();
  };
  let moneyInRead: { version: number; lists: Promise<MoneyInLists> } | null = null;
  // The reads pages brought (`show`), and whether one has been shown yet.
  const shown = new WeakSet<TabView>();
  let first = true;
  let saving = 0;
  // Sends still waiting for the server's answer (a subset of `saving` and `queued`): only these are lost by leaving.
  let unanswered = 0;
  const answered = async <T,>(send: () => Promise<T>): Promise<T> => {
    unanswered += 1;
    try {
      return await send();
    } finally {
      unanswered -= 1;
      notify();
    }
  };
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
      result = await answered(send);
    } catch {
      return failed();
    }
    if (!result.ok || !result.entry) return result;
    // Saved; the change stands whatever happens next.
    await loadBack(true);
    return result;
  };
  /**
   * Reads the screen back, trying twice: the one rule for every read-back. Only after something was saved (`saved`:
   * true) does a read that fails both times bring "Saved. Reload to see it." (and To review holds its cards); after a
   * server render the screen didn't show (`"render"`), "This may be behind. Reload to see the latest.". A read after an
   * answer that never came is just tried, never taken as proof of a save.
   */
  const loadBack = async (saved: boolean | "render") => {
    if (saved) savedSeq += 1;
    if (saved === true) lastSaveSeq = savedSeq;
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
  /** A server render's read: it reflects every change saved before it. */
  const reflectsAll = () => {
    loadedSeq = savedSeq;
    lastLoadFailed = false;
    version += 1;
    notify();
  };
  return {
    getView: () => view,
    getVersion: () => version,
    // A save of yours not read back (To review holds its cards for it): only a save, never a render the screen didn't show.
    getStale: () => lastSaveSeq > loadedSeq && lastLoadFailed,
    getStaleWords: () => (savedSeq > loadedSeq && lastLoadFailed ? (lastSaveSeq > loadedSeq ? "Saved. Reload to see it." : "This may be behind. Reload to see the latest.") : null),
    getSaving: () => saving,
    getPending: () => saving + queued.length,
    getUnanswered: () => unanswered + queued.length,
    replace(read) {
      if (sameScreen(read.key, key)) {
        view = take(read);
        reflectsAll();
        return;
      }
      // Only what every screen counts: the screen's own rows and numbers are the page's read, which says on its own
      // whether it's caught up (`show`), so this never clears the reload notice.
      view = take(overShell(view, read));
      version += 1;
      notify();
    },
    show(read) {
      // Shown already and still on screen: nothing to do (React running the effect twice, a re-render).
      if (shown.has(read) && onPage(key, read.key)) return;
      // A screen brought back by Back or Forward comes from the router's cache, as it was read then: it's the screen
      // on screen again at once, and read again, since a change may have landed since.
      const cached = shown.has(read);
      shown.add(read);
      // A new server render of the same list (a sheet saved, a sync) keeps the rows you've drawn and the row beside it.
      const sameList = read.key.screen === "activity" && key.screen === "activity" && read.key.query === key.query;
      const next: ScreenKey = sameList && key.screen === "activity" && read.key.screen === "activity" ? { ...read.key, rows: Math.max(read.key.rows, key.rows), beside: key.beside } : read.key;
      key = next;
      if (sameList && !holds(read, next)) {
        // Shorter than what's drawn, or without the row beside it: never shown over the list drawn (part of it would be
        // older than the rest). The list is read again at its size; until then it stays as it is, and if that read fails,
        // the screen says it's behind (Reload), as after a save.
        view = { ...view, key: next };
        first = false;
        void loadBack("render");
        return;
      }
      // The first page of a load came with the drafts the layout read: nothing to read again yet.
      view = { ...(first ? { ...read, drafts: shownDrafts() } : take(read)), key: next };
      first = false;
      if (cached) {
        // The router's copy, read before any change since: it reflects nothing new, so the reload notice stays as it is.
        version += 1;
        notify();
        void loadBack(false);
      } else reflectsAll();
    },
    hasShown: (read) => shown.has(read) && onPage(key, read.key),
    getScreenFailed: () => failedKey !== null && sameScreen(failedKey, key) && !sameScreen(view.key, key),
    async setScreen(next) {
      const retry = failedKey !== null && sameScreen(failedKey, next);
      if (sameScreen(next, key) && !retry) return;
      key = next;
      const ask = ++asks;
      if (failedKey) {
        failedKey = null;
        notify();
      }
      // Activity's list as it is, only a row picked beside it that's here already: nothing to read (J and K read nothing).
      if (holds(view, next)) {
        view = { ...view, key: next };
        notify();
        return;
      }
      let read: TabView;
      try {
        read = await actions.readScreen(next);
      } catch {
        // Couldn't be read (offline, signed out): the screen stays as it was, says so (`getScreenFailed`), and asking
        // for it again (Try again), or the next read after a change, reads this key.
        if (ask === asks) {
          failedKey = next;
          notify();
        }
        return;
      }
      // A newer screen asked for since: this one is never shown.
      if (!sameScreen(next, key)) return;
      view = take(read);
      version += 1;
      notify();
    },
    async more() {
      const page = view.activity;
      if (view.key.screen !== "activity" || !page?.after || page.ids.length >= page.count) return false;
      const asked = view.key;
      let next: Awaited<ReturnType<typeof actions.moreActivity>>;
      try {
        next = await actions.moreActivity({ query: page.query, after: page.after });
      } catch {
        return false;
      }
      // The list changed under it (other filters, a change read back): this page isn't the next one any more.
      if (!sameScreen(asked, key) || view.activity !== page || !next.page) return false;
      const place = { ...view.place, ...next.place };
      const ids = [...next.page.ids];
      key = { ...asked, rows: page.ids.length + ids.length };
      view = {
        ...view,
        key,
        state: mergeSlices(view.state, next.state, (id) => place[id] ?? 0),
        rows: [...view.rows.filter((r) => !next.rows.some((n) => n.row.id === r.row.id)), ...next.rows],
        place,
        likely: { ...view.likely, ...next.likely },
        activity: { ...page, ids: [...page.ids, ...ids], after: next.page.after },
      };
      notify();
      return true;
    },
    moneyIn() {
      if (!moneyInRead || moneyInRead.version !== version) {
        const read = { version, lists: actions.moneyIn() };
        // A read that failed is tried again next time.
        read.lists.catch(() => {
          if (moneyInRead === read) moneyInRead = null;
        });
        moneyInRead = read;
      }
      return moneyInRead.lists;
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
    history: (ask) => actions.history(ask),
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
          result = await answered(() => inOrder(() => actions.undoSave({ entries, drafts })));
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
          run = await answered(() => inOrder(() => actions.confirm(rowIds)));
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
 * `initial` is the layout's own read (`{ screen: "shell" }`: To review's queue and drafts, what every screen counts),
 * new on every server render (a full load, or `router.refresh()` after Accounts connects or disconnects, or a sync).
 * Each new one is laid into the same store (`replace`), so the screens never keep rows the server no longer has, and
 * a draft save still on its way (or its reply) is never lost to a fresh store. Each page brings its own screen's read
 * (`ScreenView`).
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
  const stale = useSyncExternalStore(store.subscribe, store.getStaleWords, store.getStaleWords);
  // Drafts live on the server, so leaving loses nothing once it has them: the browser asks first only while a change
  // or an answer is still on its way, unanswered (never while a saved one is only being read back).
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (store.getUnanswered() > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [store]);
  return (
    <StoreContext.Provider value={store}>
      <StaleNotice words={stale} />
      {children}
    </StoreContext.Provider>
  );
}

/** Shown on every screen when a saved change, or a change the screen didn't show yet, couldn't be read: the screen may be behind. */
export function StaleNotice({ words }: { words: string | null }) {
  if (!words) return null;
  return (
    <div
      role="status"
      data-testid="stale-notice"
      className="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg"
    >
      <span>{words}</span>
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

/** The page's own read of its screen, for the screens under it until the store shows it (`ScreenView`). */
const ScreenContext = createContext<TabView | null>(null);

/**
 * A page's read of its screen (`readScreen`, in the same server render as the page): what the screens under it show,
 * from their first render (on the server and in the browser alike), and then the store's, which shows it from here on
 * and reads its key again after every change. A new read (a new server render) is shown the same way.
 */
export function ScreenView({ view, children }: { view: TabView; children: React.ReactNode }) {
  const store = useTabStore();
  useLayoutEffect(() => {
    store.show(view);
  }, [store, view]);
  return <ScreenContext.Provider value={view}>{children}</ScreenContext.Provider>;
}

export function useTabView(): TabView {
  const store = useTabStore();
  const page = useContext(ScreenContext);
  const view = useSyncExternalStore(store.subscribe, store.getView, store.getView);
  // Under a page whose read the store hasn't shown yet (its first render, before its effect): the page's own read.
  return page && !store.hasShown(page) ? page : view;
}

/** The screen asked for couldn't be read (`getScreenFailed`): Activity says so, with Try again, in place of its list. */
export function useScreenFailed(): boolean {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getScreenFailed, store.getScreenFailed);
}

/** True while a change is on its way to the server. */
export function useTabSaving(): boolean {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getSaving, store.getSaving) > 0;
}

/**
 * The lists a money-in card picks from (every purchase, every charge, as saved), read from the server once per saved
 * change while `on`: null until the first read is here; the last read stays while the next one is on its way.
 */
export function useMoneyIn(on = true): MoneyInLists | null {
  const store = useTabStore();
  const version = useTabVersion();
  const [lists, setLists] = useState<MoneyInLists | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    store.moneyIn().then(
      (read) => live && setLists(read),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [store, version, on]);
  return lists;
}

export function useTabVersion(): number {
  const store = useTabStore();
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
}
