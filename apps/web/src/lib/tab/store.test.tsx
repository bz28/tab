import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

import type { TabView } from "@/lib/tab/screen";

const actions = vi.hoisted(() => {
  const names = ["setType", "setCategory", "setNote", "review", "splitEven", "splitCustom", "justMe", "notMine", "link", "notPayback", "paidBackFor", "refund", "paidInCash", "onMe", "pairTransfer", "unpair", "createPerson", "pickTie", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "addRow", "editRow", "deleteRow", "readScreen", "moreActivity", "moneyIn", "undo", "history", "saveDraft", "clearDraft", "previewConfirm", "confirm", "readDrafts", "undoSave"];
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as Record<string, ReturnType<typeof vi.fn>> & {
    review: ReturnType<typeof vi.fn>;
    undo: ReturnType<typeof vi.fn>;
    readScreen: ReturnType<typeof vi.fn>;
    moreActivity: ReturnType<typeof vi.fn>;
    saveDraft: ReturnType<typeof vi.fn>;
    clearDraft: ReturnType<typeof vi.fn>;
    readDrafts: ReturnType<typeof vi.fn>;
    confirm: ReturnType<typeof vi.fn>;
    undoSave: ReturnType<typeof vi.fn>;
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
  expect(renderToStaticMarkup(<StaleNotice stale={store.getStale()} />)).toContain("Saved. Reload to see it.");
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
  expect(renderToStaticMarkup(<StaleNotice stale={store.getStale()} />)).toBe("");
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
