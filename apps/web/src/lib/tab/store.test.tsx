import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi, type Mock } from "vitest";

import type { TabView } from "@/lib/tab/screen";

/** A mocked server action: every one answers with a promise, so what a mock gives back is one too. */
type ServerAction = Mock<(...args: never[]) => Promise<unknown>>;

const actions = vi.hoisted(() => {
  const names = ["takeOffDropped", "setType", "setCategory", "setNote", "review", "splitEven", "splitCustom", "justMe", "notMine", "addPerson", "removePerson", "refund", "link", "linkToPerson", "unlink", "paidInCash", "onMe", "onMeFor", "unsettle", "setRestIsIncome", "notPayback", "paidBackFor", "paidAnotherWay", "removeCashPayment", "pairTransfer", "unpair", "keepPair", "pickTie", "dismissLoose", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "createPerson", "forgetName", "renamePerson", "setVenmoHandle", "deletePerson", "setStartingBalance", "removeStartingBalance", "addRow", "editRow", "deleteRow", "makeRule", "editRule", "deleteRule", "notThisTime", "previewRule", "readScreen", "moreActivity", "moneyIn", "undo", "history", "saveDraft", "clearDraft", "previewConfirm", "confirm", "readDrafts", "undoSave"];
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as Record<string, ServerAction> & {
    review: ServerAction;
    unlink: ServerAction;
    undo: ServerAction;
    readScreen: ServerAction;
    moreActivity: ServerAction;
    saveDraft: ServerAction;
    clearDraft: ServerAction;
    readDrafts: ServerAction;
    confirm: ServerAction;
    undoSave: ServerAction;
  };
});
vi.mock("@/lib/server/labels/actions", () => actions);

const { createServerStore, StaleNotice, undoOfSave } = await import("./store");

const view = { key: { screen: "shell" }, rows: [], toReview: [], ties: {}, drafts: [], place: {} } as unknown as TabView;
const saved = { ok: true, entry: { id: "e1", patches: [] }, loose: [] };

beforeEach(() => vi.clearAllMocks());

test("a saved change stays saved when reading it back fails, and every screen is told to reload", async () => {
  actions.review.mockResolvedValue(saved);
  actions.undo.mockResolvedValue(saved);
  actions.readScreen.mockRejectedValue(new Error("network"));
  const store = createServerStore(view);
  const told = vi.fn();
  store.subscribe(told);
  expect(store.getStale()).toBe(false);
  // Any change, an undo included: the notice is the store's, not each caller's.
  expect(await store.undo("e0")).toEqual(saved);
  expect(actions.readScreen).toHaveBeenCalledTimes(2);
  expect(store.getStale()).toBe(true);
  expect(told).toHaveBeenCalled();
  expect(renderToStaticMarkup(<StaleNotice words={store.getStaleWords()} />)).toContain("Saved. Reload to see it.");
});

test("a saved change is read back, and the screens see the new view", async () => {
  const next = { ...view, toReview: ["x"] } as unknown as TabView;
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockResolvedValue(next);
  const store = createServerStore(view);
  const result = await store.change({ kind: "review", rowId: "r" });
  expect(result).toEqual(saved);
  expect(store.getView()).toEqual(next);
  expect(store.getVersion()).toBe(1);
});

test("O5 every change a screen can make reaches its action: Unlink on a row's screen, and its question's answer, too", async () => {
  actions.unlink.mockResolvedValue(saved);
  actions.readScreen.mockResolvedValue(view);
  const store = createServerStore(view);
  const share = { rowId: "pietros", person: "sam" };
  expect(await store.change({ kind: "unlink", paymentRowId: "venmo", share, takeShare: true })).toEqual(saved);
  expect(actions.unlink).toHaveBeenCalledWith({ paymentRowId: "venmo", share, takeShare: true });
});

test("signed out (the session reads null): says to sign in again", async () => {
  actions.review.mockRejectedValue(new Error("An error occurred in the Server Components render"));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => null }));
  expect(await createServerStore(view).change({ kind: "review", rowId: "r" })).toEqual({ ok: false, error: "Sign in again to save that" });
  vi.unstubAllGlobals();
});

test("the reload notice goes once a later change reads everything back", async () => {
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce(new Error("network")).mockResolvedValue(view);
  const store = createServerStore(view);
  await store.change({ kind: "review", rowId: "r" });
  expect(store.getStale()).toBe(true);
  await store.change({ kind: "review", rowId: "r2" });
  expect(store.getStale()).toBe(false);
  expect(renderToStaticMarkup(<StaleNotice words={store.getStaleWords()} />)).toBe("");
});

test("an older change's failed read-back doesn't bring the notice back after a newer read caught up", async () => {
  // Reads run in order: A's first read fails, B's read (after both saves) works, A's retry fails.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  actions.review.mockResolvedValueOnce(saved).mockImplementationOnce(async () => {
    await gate;
    return saved;
  });
  actions.readScreen
    .mockImplementationOnce(async () => {
      release();
      await Promise.resolve();
      throw new Error("network");
    })
    .mockResolvedValueOnce(view)
    .mockRejectedValueOnce(new Error("network"));
  const store = createServerStore(view);
  await Promise.all([store.change({ kind: "review", rowId: "a" }), store.change({ kind: "review", rowId: "b" })]);
  expect(store.getStale()).toBe(false);
});

test("no reload notice flashes when the first read-back fails and the retry works", async () => {
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockRejectedValueOnce(new Error("network")).mockResolvedValue(view);
  const store = createServerStore(view);
  const seen: boolean[] = [];
  store.subscribe(() => seen.push(store.getStale()));
  await store.change({ kind: "review", rowId: "r" });
  expect(seen).not.toContain(true);
  expect(store.getStale()).toBe(false);
});

test("the store says it's saving until the change lands, so a screen can say so", async () => {
  let answer!: (result: typeof saved) => void;
  actions.review.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  actions.readScreen.mockResolvedValue(view);
  const store = createServerStore(view);
  const pending = store.change({ kind: "review", rowId: "r" });
  // Nothing changes on screen before the server answers: the view is what was saved.
  expect(store.getView()).toBe(view);
  expect(store.getSaving()).toBe(1);
  answer(saved);
  await pending;
  expect(store.getSaving()).toBe(0);
});

/** A view with one row in To review, and its draft. */
const withDraft = () => {
  const state = { ledger: { rows: [{ id: "r", amount: -1000 }], labels: {}, settlements: [] }, reviewed: {}, pairs: {} };
  const draft = { rowId: "r", draft: { answer: { kind: "justMe", rowId: "r" } }, status: "ready", why: null };
  return { ...view, state, rows: [{ row: { id: "r", amount: -1000 } }], drafts: [draft] } as unknown as TabView;
};

test("M7 the screen's drafts are the server's: two refused saves fall back to the draft the server holds, never to a save that never landed", async () => {
  actions.saveDraft.mockResolvedValue({ ok: false, error: "That isn't an answer Tab knows" });
  const store = createServerStore(withDraft());
  const a = store.saveDraft("r", { answer: { kind: "notMine", rowId: "r", people: ["alex"] } });
  const b = store.saveDraft("r", { answer: { kind: "setType", rowId: "r", type: "Transfer" } });
  // On screen at once: the newest.
  expect(store.getView().drafts.map((d) => d.draft.answer?.kind)).toEqual(["setType"]);
  expect(store.getPending()).toBe(2);
  await a;
  await b;
  // Both refused: the server's own draft (Just me), never A.
  expect(store.getView().drafts.map((d) => d.draft.answer?.kind)).toEqual(["justMe"]);
  expect(store.getPending()).toBe(0);
  // What the screen saw goes with each save: the row's fingerprint and amount.
  expect(actions.saveDraft.mock.calls[0]?.[0]).toMatchObject({ rowId: "r", seen: { version: expect.any(String), amount: -1000 } });
});

test("M7 a saved draft is the server's copy, and an older refusal never undoes it", async () => {
  let refuse: (v: unknown) => void = () => {};
  actions.saveDraft
    .mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)))
    .mockImplementationOnce(async ({ draft }: { draft: unknown }) => ({ ok: true, draft: { rowId: "r", draft, status: "look", why: "changed" } }));
  const store = createServerStore(withDraft());
  const first = store.saveDraft("r", { answer: { kind: "notMine", rowId: "r", people: ["alex"] } });
  const second = store.saveDraft("r", { answer: { kind: "setType", rowId: "r", type: "Transfer" } });
  await vi.waitFor(() => expect(actions.saveDraft).toHaveBeenCalledTimes(1));
  refuse({ ok: false, error: "no" });
  await first;
  expect(store.getView().drafts.map((d) => d.draft.answer?.kind)).toEqual(["setType"]);
  await second;
  // The server's answer, its status included.
  expect(store.getView().drafts).toEqual([{ rowId: "r", draft: { answer: { kind: "setType", rowId: "r", type: "Transfer" } }, status: "look", why: "changed" }]);
});

test("M7 clearing leaves no draft; a save whose answer never came back is read again from the server", async () => {
  actions.clearDraft.mockResolvedValue({ ok: true });
  const store = createServerStore(withDraft());
  expect(await store.clearDraft("r")).toEqual({ ok: true });
  expect(store.getView().drafts).toEqual([]);
  // The network drops the reply: what the server holds is read back, not guessed.
  actions.saveDraft.mockRejectedValue(new Error("network"));
  actions.readDrafts.mockResolvedValue([{ rowId: "r", draft: { answer: { kind: "review", rowId: "r" } }, status: "ready", why: null }]);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ user: {} }) }));
  await store.saveDraft("r", { answer: { kind: "justMe", rowId: "r" } });
  vi.unstubAllGlobals();
  expect(actions.readDrafts).toHaveBeenCalled();
  expect(store.getView().drafts.map((d) => d.draft.answer?.kind)).toEqual(["review"]);
});

test("M7 a save whose reply was lost, but which the server holds, is saved: no 'try again'", async () => {
  const sent = { answer: { kind: "justMe" as const, rowId: "r" } };
  actions.saveDraft.mockRejectedValue(new Error("network"));
  // Read back: the server holds exactly what was sent (its keys in its own order).
  actions.readDrafts.mockResolvedValue([{ rowId: "r", draft: { answer: { rowId: "r", kind: "justMe" } }, status: "ready", why: null }]);
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  expect(await store.saveDraft("r", sent)).toEqual({ ok: true });
  expect(store.getView().drafts.map((d) => d.rowId)).toEqual(["r"]);
});

test("M7 a draft saved again goes last, as the server keeps them (the order Confirm plans in)", async () => {
  const two = { ...withDraft(), drafts: [...withDraft().drafts, { rowId: "s", draft: { answer: { kind: "justMe", rowId: "s" } }, status: "ready", why: null }] } as unknown as TabView;
  actions.saveDraft.mockImplementation(async ({ rowId, draft }: { rowId: string; draft: unknown }) => ({ ok: true, draft: { rowId, draft, status: "ready", why: null } }));
  const store = createServerStore(two);
  await store.saveDraft("r", { answer: { kind: "setType", rowId: "r", type: "Transfer" } });
  expect(store.getView().drafts.map((d) => d.rowId)).toEqual(["s", "r"]);
});

test("M7 a full read never sets the drafts: they're read again through the queue, after every write", async () => {
  // The read comes back without a draft whose save is still on its way.
  let finishSave: (v: unknown) => void = () => {};
  actions.saveDraft.mockImplementation(() => new Promise((resolve) => (finishSave = resolve)));
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockResolvedValue({ ...withDraft(), drafts: [] } as unknown as TabView);
  const draft = { answer: { kind: "notMine" as const, rowId: "r", people: ["alex"] } };
  actions.readDrafts.mockResolvedValue([{ rowId: "r", draft, status: "ready", why: null }]);
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  const saving = store.saveDraft("r", draft);
  await store.change({ kind: "review", rowId: "x" });
  expect(store.getView().drafts.map((d) => d.rowId)).toEqual(["r"]);
  finishSave({ ok: true, draft: { rowId: "r", draft, status: "ready", why: null } });
  await saving;
  await vi.waitFor(() => expect(actions.readDrafts).toHaveBeenCalled());
  expect(store.getView().drafts.map((d) => d.rowId)).toEqual(["r"]);
});

test("M7 a server render read before a draft landed never wipes it, even after another read was taken", async () => {
  const draft = { answer: { kind: "justMe" as const, rowId: "r" } };
  actions.saveDraft.mockImplementation(async ({ rowId, draft: d }: { rowId: string; draft: unknown }) => ({ ok: true, draft: { rowId, draft: d, status: "ready", why: null } }));
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockResolvedValue({ ...withDraft(), drafts: [{ rowId: "r", draft, status: "ready", why: null }] } as unknown as TabView);
  actions.readDrafts.mockResolvedValue([{ rowId: "r", draft, status: "ready", why: null }]);
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  await store.saveDraft("r", draft);
  await store.change({ kind: "review", rowId: "x" });
  // The old render, read before the save: no draft in it.
  store.replace({ ...withDraft(), drafts: [] } as unknown as TabView);
  expect(store.getView().drafts.map((d) => d.rowId)).toEqual(["r"]);
  await vi.waitFor(() => expect(actions.readDrafts).toHaveBeenCalledTimes(2));
  expect(store.getView().drafts.map((d) => d.rowId)).toEqual(["r"]);
});

test("M7 a Confirm whose reply was lost never guesses: it reads back what's true and says so", async () => {
  actions.confirm.mockRejectedValue(new Error("network"));
  // Something landed: r's draft is gone (saved, or dropped: the screen can't tell, so it doesn't say which).
  actions.readDrafts.mockResolvedValue([]);
  actions.readScreen.mockResolvedValue({ ...withDraft(), drafts: [] } as unknown as TabView);
  const store = createServerStore(withDraft());
  const run = await store.confirm(["r"]);
  expect(run).toEqual({ failed: expect.stringContaining("Tab didn't hear back from Confirm. The drafts here") });
  expect(actions.readScreen).toHaveBeenCalled();
  expect(store.getView().drafts).toEqual([]);
  // Nothing landed: every draft is still there, and it says why.
  actions.readDrafts.mockResolvedValue(withDraft().drafts);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ user: {} }) }));
  expect(await createServerStore(withDraft()).confirm(["r"])).toEqual({ failed: "That couldn't be saved. Try again" });
  vi.unstubAllGlobals();
});

test("M7 a lost-reply save replaced by a later answer to the same card isn't reported as failed", async () => {
  let drop: (e: unknown) => void = () => {};
  actions.saveDraft
    .mockImplementationOnce(() => new Promise((_, reject) => (drop = reject)))
    .mockImplementationOnce(async ({ rowId, draft }: { rowId: string; draft: unknown }) => ({ ok: true, draft: { rowId, draft, status: "ready", why: null } }));
  actions.readDrafts.mockResolvedValue([]);
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  const first = store.saveDraft("r", { answer: { kind: "justMe", rowId: "r" } });
  const second = store.saveDraft("r", { answer: { kind: "setType", rowId: "r", type: "Transfer" } });
  await vi.waitFor(() => expect(actions.saveDraft).toHaveBeenCalledTimes(1));
  drop(new Error("network"));
  expect(await first).toEqual({ ok: true });
  await second;
  expect(store.getView().drafts.map((d) => d.draft.answer?.kind)).toEqual(["setType"]);
});

test("M7 confirmed drafts leave the screen as soon as Confirm answers, before any read of the drafts", async () => {
  actions.confirm.mockResolvedValue({ confirmed: ["r"], refused: [], changes: { months: [], owedToYou: { before: 0, after: 0 }, people: [] }, entries: [{ id: "e1" }] });
  actions.readScreen.mockResolvedValue({ ...withDraft(), toReview: [], drafts: [] } as unknown as TabView);
  actions.readDrafts.mockImplementation(() => new Promise(() => {}));
  const store = createServerStore(withDraft());
  await store.confirm(["r"]);
  expect(store.getView().drafts).toEqual([]);
});

test("M7 a Confirm whose reply was lost, and whose read-back fails too, never says it wasn't saved", async () => {
  actions.confirm.mockRejectedValue(new Error("network"));
  actions.readDrafts.mockRejectedValue(new Error("network"));
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  expect(await createServerStore(withDraft()).confirm(["r"])).toEqual({ failed: "Tab didn't hear back from Confirm, and can't check right now. Reload to see what was saved." });
  vi.unstubAllGlobals();
});

test("M7 a Confirm that confirms nothing reads the drafts again, so ones already gone leave the screen", async () => {
  actions.confirm.mockResolvedValue({ confirmed: [], refused: [], changes: { months: [], owedToYou: { before: 0, after: 0 }, people: [] }, entries: [] });
  actions.readDrafts.mockResolvedValue([]);
  const store = createServerStore(withDraft());
  await store.confirm(["r"]);
  await vi.waitFor(() => expect(store.getView().drafts).toEqual([]));
});

test("M7 a lost Confirm reply whose read-back fails never brings 'Saved'; it's tried twice like every read-back", async () => {
  actions.confirm.mockRejectedValue(new Error("network"));
  actions.readDrafts.mockResolvedValue([]);
  actions.readScreen.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ ...withDraft(), drafts: [] } as unknown as TabView);
  const store = createServerStore(withDraft());
  expect(await store.confirm(["r"])).toEqual({ failed: expect.stringContaining("didn't hear back") });
  expect(actions.readScreen).toHaveBeenCalledTimes(2);
  expect(store.getStale()).toBe(false);
  // Both fail: still no "Saved" (nothing is known to be saved).
  actions.readScreen.mockRejectedValue(new Error("network"));
  const other = createServerStore(withDraft());
  await other.confirm(["r"]);
  expect(other.getStale()).toBe(false);
});

test("M7 a lost Confirm reply is judged by every asked draft, not only the ones the screen had heard back about", async () => {
  // The screen never heard back about r's draft; Confirm's reply is lost; the read shows r gone: unknown, never "not saved".
  actions.confirm.mockRejectedValue(new Error("network"));
  actions.readDrafts.mockResolvedValue([]);
  actions.readScreen.mockResolvedValue({ ...withDraft(), drafts: [] } as unknown as TabView);
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  expect(await store.confirm(["r"])).toEqual({ failed: expect.stringContaining("didn't hear back") });
});

test("U6 Save's Undo waits behind every draft write before it, then shows the server's answers and saved state again", async () => {
  let finishSave: (v: unknown) => void = () => {};
  actions.saveDraft.mockImplementation(() => new Promise((resolve) => (finishSave = resolve)));
  actions.undoSave.mockResolvedValue({ ok: true, entries: [], restored: ["r"] });
  const back = { rowId: "r", draft: { answer: { kind: "justMe", rowId: "r" } }, status: "ready", why: null };
  actions.readDrafts.mockResolvedValue([back]);
  actions.readScreen.mockResolvedValue({ ...withDraft(), drafts: [] } as unknown as TabView);
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  const pending = store.saveDraft("r", { answer: { kind: "notMine", rowId: "r", people: ["alex"] } });
  const undone = store.undoSave(["e1"], [{ rowId: "r", draft: back.draft as never }]);
  await Promise.resolve();
  // Behind the save on its way: not sent yet.
  expect(actions.undoSave).not.toHaveBeenCalled();
  finishSave({ ok: true, draft: { rowId: "r", draft: { answer: { kind: "notMine", rowId: "r", people: ["alex"] } }, status: "ready", why: null } });
  await pending;
  expect(await undone).toEqual({ ok: true, restored: 1 });
  expect(actions.undoSave).toHaveBeenCalledWith({ entries: ["e1"], drafts: [{ rowId: "r", draft: back.draft }] });
  expect(actions.readScreen).toHaveBeenCalled();
  expect(store.getView().drafts).toEqual([back]);
  expect(store.getSaving()).toBe(0);
  // A refusal says why, and changes nothing on screen.
  actions.undoSave.mockResolvedValue({ ok: false, error: "This changed again since: undo the newer change first" });
  expect(await store.undoSave(["e1"], [])).toEqual({ ok: false, error: "This changed again since: undo the newer change first" });
});

test("U2 a draft put back (Discard's Undo) goes with the row as it was answered, never as the screen shows it now", async () => {
  actions.saveDraft.mockImplementation(async ({ rowId, draft, seen }: { rowId: string; draft: unknown; seen: unknown }) => ({ ok: true, draft: { rowId, draft, seen, status: "look", why: "changed" } }));
  const store = createServerStore({ ...withDraft(), drafts: [] } as unknown as TabView);
  const answered = { version: "as-answered", amount: -1000 };
  await store.saveDraft("r", { answer: { kind: "justMe", rowId: "r" } }, answered);
  expect(actions.saveDraft.mock.calls[0]?.[0]).toMatchObject({ seen: answered });
  expect(store.getView().drafts[0]).toMatchObject({ status: "look", seen: answered });
});

test("U6 Save's Undo is offered only when the Save wrote something, and undoes exactly the answers it saved", async () => {
  actions.undoSave.mockResolvedValue({ ok: true, entries: [], restored: ["r"] });
  const store = createServerStore(withDraft());
  const drafts = [
    { rowId: "r", draft: { answer: { kind: "justMe" as const, rowId: "r" } } },
    { rowId: "s", draft: { answer: { kind: "justMe" as const, rowId: "s" } } },
  ];
  const run = (entries: string[], confirmed: string[]) => ({ confirmed, refused: [], changes: { months: [], owedToYou: { before: 0, after: 0 }, people: [] }, entries: entries.map((id) => ({ id }) as never) });
  // An answer that changed nothing saves, and writes no history: nothing to undo, so no Undo.
  expect(undoOfSave(store, run([], ["r"]), drafts)).toBeUndefined();
  // Otherwise Undo takes back its entries and puts back only the answers it saved.
  await undoOfSave(store, run(["e1"], ["r"]), drafts)?.();
  expect(actions.undoSave).toHaveBeenCalledWith({ entries: ["e1"], drafts: [drafts[0]] });
});

// ---------------------------------------------------------------- V: each screen reads only what it shows

/** A screen's view, as the server sends it: one row in its slice, at `at` in your history's order. */
const screenView = (key: TabView["key"], rows: { id: string; at: number; name?: string }[], more: Partial<TabView> = {}): TabView =>
  ({
    ...view,
    key,
    state: {
      ledger: { rows: rows.map((r) => ({ id: r.id, name: r.name ?? r.id })), labels: {}, settlements: [], people: [], startingBalances: [] },
      reviewed: {},
      notes: {},
      pairs: {},
      apart: {},
      pairKept: {},
      pairedOver: {},
      landed: {},
      ties: {},
      loose: {},
      settledAt: {},
    },
    rows: rows.map((r) => ({ row: { id: r.id, name: r.name ?? r.id } })),
    place: Object.fromEntries(rows.map((r) => [r.id, r.at])),
    ...more,
  }) as unknown as TabView;

const activity = (query: string, rows = 150) => ({ screen: "activity" as const, query, rows, beside: null });

test("V5 after a change only the screen on screen is read again (its key), never your whole history", async () => {
  actions.review.mockResolvedValue(saved);
  actions.readDrafts.mockResolvedValue([]);
  const row = screenView({ screen: "row", rowId: "r" }, [{ id: "r", at: 0 }]);
  actions.readScreen.mockResolvedValue(row);
  const store = createServerStore(view);
  store.show(row);
  await store.change({ kind: "review", rowId: "r" });
  expect(actions.readScreen).toHaveBeenCalledTimes(1);
  expect(actions.readScreen).toHaveBeenCalledWith({ screen: "row", rowId: "r" });
  expect(store.getView()).toEqual(row);
});

test("V5 a read for a screen that's no longer on screen is never shown: the newest filters' list is", async () => {
  let finishOld!: (v: TabView) => void;
  const old = screenView(activity("?q=a"), [{ id: "a", at: 0 }]);
  const now = screenView(activity("?q=ab"), [{ id: "b", at: 1 }]);
  actions.readScreen.mockImplementationOnce(() => new Promise<TabView>((resolve) => (finishOld = resolve))).mockResolvedValueOnce(now);
  const store = createServerStore(view);
  const first = store.setScreen(activity("?q=a"));
  await store.setScreen(activity("?q=ab"));
  finishOld(old);
  await first;
  expect(store.getView()).toEqual(now);
  // The store reads the newest screen again after a change.
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockResolvedValue(now);
  await store.change({ kind: "review", rowId: "b" });
  expect(actions.readScreen).toHaveBeenLastCalledWith(activity("?q=ab"));
});

test("T7 a new list that can't be read says so, and asking for it again reads it again", async () => {
  const now = screenView(activity("?q=ab"), [{ id: "b", at: 1 }]);
  actions.readScreen.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(now);
  const store = createServerStore(view);
  expect(store.getScreenFailed()).toBe(false);
  await store.setScreen(activity("?q=ab"));
  // The view is still the screen before it, and the store says the one asked for failed (never loading for good).
  expect(store.getView()).toEqual(view);
  expect(store.getScreenFailed()).toBe(true);
  // Try again: the same screen is read again, and once it's here nothing has failed.
  await store.setScreen(activity("?q=ab"));
  expect(actions.readScreen).toHaveBeenCalledTimes(2);
  expect(store.getView()).toEqual(now);
  expect(store.getScreenFailed()).toBe(false);
  // Asked for once it's here: nothing to read.
  await store.setScreen(activity("?q=ab"));
  expect(actions.readScreen).toHaveBeenCalledTimes(2);
});

test("T7 an older read of a screen failing while a newer read of it is on its way says nothing failed", async () => {
  let failFirst!: (e: Error) => void;
  let finishSecond!: (v: TabView) => void;
  const a = screenView(activity("?q=a"), [{ id: "a", at: 0 }]);
  const b = screenView(activity("?q=b"), [{ id: "b", at: 1 }]);
  actions.readScreen
    .mockImplementationOnce(() => new Promise<TabView>((_, reject) => (failFirst = reject)))
    .mockResolvedValueOnce(b)
    .mockImplementationOnce(() => new Promise<TabView>((resolve) => (finishSecond = resolve)));
  const store = createServerStore(view);
  const first = store.setScreen(activity("?q=a"));
  await store.setScreen(activity("?q=b"));
  const second = store.setScreen(activity("?q=a"));
  failFirst(new Error("network"));
  await first;
  expect(store.getScreenFailed()).toBe(false);
  finishSecond(a);
  await second;
  expect(store.getView()).toEqual(a);
  expect(store.getScreenFailed()).toBe(false);
});

test("V5 the same list with no more rows than it has drawn, or another row beside it that's here, reads nothing", async () => {
  const page = { query: "", ids: ["a", "b"], count: 2, span: null, listed: {}, months: [], after: null };
  const list = screenView(activity(""), [{ id: "a", at: 0 }, { id: "b", at: 1 }], { activity: page as never });
  const store = createServerStore(view);
  store.show(list);
  await store.setScreen({ ...activity(""), beside: "b" });
  expect(actions.readScreen).not.toHaveBeenCalled();
});

test("V6 Activity's next page comes after the rows drawn: its rows join the slice in your history's order, and a change reads them all again", async () => {
  const first = { query: "", ids: ["new"], count: 2, span: null, listed: {}, months: [], after: { date: "2026-12-20", row: { id: "new", postedDate: "2026-12-20", name: "new", amount: -100 } } };
  const list = screenView(activity(""), [{ id: "new", at: 5 }], { activity: first as never, likely: { new: ["coffee"] } });
  actions.moreActivity.mockResolvedValue({
    page: { ...first, ids: ["old"], after: { date: "2026-12-01", row: { id: "old", postedDate: "2026-12-01", name: "old", amount: -100 } } },
    ...screenView(activity(""), [{ id: "old", at: 1 }], { likely: { old: ["gifts"] } }),
  });
  const store = createServerStore(view);
  store.show(list);
  expect(await store.more()).toBe(true);
  expect(actions.moreActivity).toHaveBeenCalledWith({ query: "", after: first.after });
  expect(store.getView().activity?.ids).toEqual(["new", "old"]);
  expect(store.getView().state.ledger.rows.map((r) => r.id)).toEqual(["old", "new"]);
  expect(store.getView().key).toEqual(activity("", 2));
  // W2: the next page's rows carry their likely categories, the first page's keep theirs.
  expect(store.getView().likely).toEqual({ new: ["coffee"], old: ["gifts"] });
  // Nothing more to draw: no read.
  expect(await store.more()).toBe(false);
  expect(actions.moreActivity).toHaveBeenCalledTimes(1);
});

test("V7 the layout's read (To review's queue, what every screen counts) is laid over a screen without losing the screen's own rows or numbers", () => {
  const home = { totals: {}, recent: [] };
  const screen = screenView({ screen: "home", period: { kind: "month", from: "2026-12-01", to: "2026-12-31" } }, [{ id: "a", at: 0 }], { home: home as never, toReview: ["a"] });
  const shell = screenView({ screen: "shell" }, [{ id: "q", at: 3, name: "queued" }], { toReview: ["q"] });
  const store = createServerStore(view);
  store.show(screen);
  store.replace(shell);
  expect(store.getView().home).toBe(home);
  expect(store.getView().toReview).toEqual(["q"]);
  expect(store.getView().rows.map((r) => r.row.id)).toEqual(["a", "q"]);
  expect(store.getView().key).toEqual(screen.key);
});

test("V7 a screen brought back by Back is the one on screen again, at once, and read again (Home never blank, never another period's numbers)", async () => {
  actions.readDrafts.mockResolvedValue([]);
  const december = { screen: "home" as const, period: { kind: "month" as const, from: "2026-12-01", to: "2026-12-31" } };
  const homeDec = screenView(december, [{ id: "a", at: 0 }], { home: { recent: [] } as never });
  const row = screenView({ screen: "row", rowId: "a" }, [{ id: "a", at: 0 }]);
  actions.readScreen.mockResolvedValue(homeDec);
  const store = createServerStore(view);
  store.show(homeDec);
  store.show(row);
  // Back: the router puts the same Home read back. Until its effect runs, the page's own read is what shows.
  expect(store.hasShown(homeDec)).toBe(false);
  store.show(homeDec);
  expect(store.getView().key).toEqual(december);
  expect(store.getView().home).not.toBeNull();
  expect(store.hasShown(homeDec)).toBe(true);
  await Promise.resolve();
  expect(actions.readScreen).toHaveBeenCalledWith(december);
  // Shown again while it's on screen (React's effect twice): nothing read.
  actions.readScreen.mockClear();
  store.show(homeDec);
  expect(actions.readScreen).not.toHaveBeenCalled();
});

test("V7 a new server render of Activity (a sheet saved, a sync) keeps the rows drawn and the row beside the list: read at that size, never cut to the first page", async () => {
  actions.readDrafts.mockResolvedValue([]);
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `r${i}`);
  const page = (n: number) => ({ query: "", ids: ids(n), count: 400, span: null, listed: {}, months: [], after: null });
  const drawn = screenView({ ...activity(""), rows: 300, beside: "r250" }, ids(300).map((id, at) => ({ id, at })), { activity: page(300) as never });
  const rendered = screenView(activity(""), ids(150).map((id, at) => ({ id, at })), { activity: page(150) as never });
  const store = createServerStore(view);
  store.show(drawn);
  actions.readScreen.mockResolvedValue(drawn);
  store.show(rendered);
  expect(store.getView().activity?.ids).toHaveLength(300);
  await vi.waitFor(() => expect(actions.readScreen).toHaveBeenCalledWith({ ...activity(""), rows: 300, beside: "r250" }));
});

test("V7 a screen brought back by Back never clears the reload notice: its copy is older than the save", async () => {
  actions.readDrafts.mockResolvedValue([]);
  const december = { screen: "home" as const, period: { kind: "month" as const, from: "2026-12-01", to: "2026-12-31" } };
  const homeDec = screenView(december, [{ id: "a", at: 0 }], { home: { recent: [] } as never });
  const row = screenView({ screen: "row", rowId: "a" }, [{ id: "a", at: 0 }]);
  const store = createServerStore(view);
  store.show(homeDec);
  store.show(row);
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockRejectedValue(new Error("network"));
  await store.change({ kind: "review", rowId: "a" });
  expect(store.getStale()).toBe(true);
  store.show(homeDec);
  await vi.waitFor(() => expect(actions.readScreen).toHaveBeenLastCalledWith(december));
  await new Promise((r) => setTimeout(r, 0));
  expect(store.getStale()).toBe(true);
});

test("V7 a server render of Activity shorter than what's drawn is never shown over it: the list stays and is read at its size; if that fails, the screen says it may be behind (never Saved: nothing was), and the layout's read never says otherwise", async () => {
  actions.readDrafts.mockResolvedValue([]);
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `r${i}`);
  const page = (n: number) => ({ query: "", ids: ids(n), count: 400, span: null, listed: {}, months: [], after: null });
  const drawn = screenView({ ...activity(""), rows: 300, beside: "r250" }, ids(300).map((id, at) => ({ id, at })), { activity: page(300) as never });
  const rendered = screenView(activity(""), ids(150).map((id, at) => ({ id, at, name: id === "r0" ? "renamed" : id })), { activity: page(150) as never });
  const store = createServerStore(view);
  store.show(drawn);
  actions.readScreen.mockRejectedValue(new Error("network"));
  store.show(rendered);
  store.replace(screenView({ screen: "shell" }, []));
  expect(store.getView().activity?.ids).toHaveLength(300);
  expect(store.getView().rows.find((r) => r.row.id === "r0")?.row.name).toBe("r0");
  await vi.waitFor(() => expect(store.getStaleWords()).not.toBeNull());
  expect(actions.readScreen).toHaveBeenCalledWith({ ...activity(""), rows: 300, beside: "r250" });
  expect(renderToStaticMarkup(<StaleNotice words={store.getStaleWords()} />)).toContain("This may be behind. Reload to see the latest.");
  // Nothing was saved: To review never says Saved and never holds its cards for it.
  expect(store.getStale()).toBe(false);
});

test("V7 the layout's read never clears the reload notice: the screen's own rows aren't in it", async () => {
  actions.readDrafts.mockResolvedValue([]);
  const row = screenView({ screen: "row", rowId: "a" }, [{ id: "a", at: 0 }]);
  const store = createServerStore(view);
  store.show(row);
  actions.review.mockResolvedValue(saved);
  actions.readScreen.mockRejectedValue(new Error("network"));
  await store.change({ kind: "review", rowId: "a" });
  expect(store.getStale()).toBe(true);
  store.replace(screenView({ screen: "shell" }, []));
  expect(store.getStale()).toBe(true);
});
