// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi, type Mock } from "vitest";

import type { TabView } from "@/lib/tab/screen";

/** A mocked server action: every one answers with a promise, so what a mock gives back is one too. */
type ServerAction = Mock<(...args: never[]) => Promise<unknown>>;

// Every server action, stood in for (the real list, so a new action never needs adding here).
vi.mock("@/lib/server/labels/actions", async (real) => Object.fromEntries(Object.keys(await real<object>()).map((n) => [n, vi.fn()])));
const { TabProvider, useTabStore, useTabView } = await import("./store");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const viewWith = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => ({ id: i })), toReview: [], ties: {}, drafts: [] }) as unknown as TabView;

function Count() {
  return <span>{useTabView().rows.length} rows</span>;
}

test("a new view from the server (router.refresh after Accounts deletes rows) replaces the old one", async () => {
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TabProvider initial={viewWith(27)}><Count /></TabProvider>));
  expect(el.textContent).toContain("27 rows");
  await act(async () => root.render(<TabProvider initial={viewWith(20)}><Count /></TabProvider>));
  expect(el.textContent).toContain("20 rows");
  await act(async () => root.unmount());
});

test("M7 a draft saved while a refresh is on its way stays: the new server render is read into the same store", async () => {
  const { saveDraft } = (await import("@/lib/server/labels/actions")) as unknown as { saveDraft: ServerAction };
  let finish: (v: unknown) => void = () => {};
  saveDraft.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
  const withRow = () =>
    ({
      rows: [{ row: { id: "r", amount: -1000 } }],
      state: { ledger: { rows: [{ id: "r", amount: -1000 }], labels: {}, settlements: [] }, reviewed: {}, pairs: {} },
      toReview: ["r"],
      ties: {},
      drafts: [],
    }) as unknown as TabView;
  const got: { store: ReturnType<typeof useTabStore> | null } = { store: null };
  function Drafts() {
    const store = useTabStore();
    useEffect(() => {
      got.store = store;
    });
    return <span>{useTabView().drafts.length} drafts</span>;
  }
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TabProvider initial={withRow()}><Drafts /></TabProvider>));
  const draft = { answer: { kind: "justMe" as const, rowId: "r" } };
  let saved: Promise<unknown> = Promise.resolve();
  await act(async () => {
    saved = (got.store as ReturnType<typeof useTabStore>).saveDraft("r", draft);
  });
  // The refresh's render, read before the save landed: no draft in it.
  await act(async () => root.render(<TabProvider initial={withRow()}><Drafts /></TabProvider>));
  expect(el.textContent).toBe("1 drafts");
  await act(async () => {
    finish({ ok: true, draft: { rowId: "r", draft, status: "ready", why: null } });
    await saved;
  });
  expect(el.textContent).toBe("1 drafts");
  await act(async () => root.unmount());
});

test("U2 leaving the page while an answer is on its way to the server asks first, on any screen (not only To review)", async () => {
  const { clearDraft } = (await import("@/lib/server/labels/actions")) as unknown as { clearDraft: ServerAction };
  let finish: (v: unknown) => void = () => {};
  clearDraft.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
  const got: { store: ReturnType<typeof useTabStore> | null } = { store: null };
  function Grab() {
    const store = useTabStore();
    useEffect(() => {
      got.store = store;
    });
    return null;
  }
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TabProvider initial={viewWith(1)}><Grab /></TabProvider>));
  const leave = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(leave()).toBe(false);
  let cleared: Promise<unknown> = Promise.resolve();
  await act(async () => {
    cleared = (got.store as ReturnType<typeof useTabStore>).clearDraft("r");
  });
  expect(leave()).toBe(true);
  finish({ ok: true });
  await act(async () => {
    await cleared;
  });
  expect(leave()).toBe(false);
  await act(async () => root.unmount());
});

test("U2 a change the server has answered never asks before leaving, even while the screen is still read back after it", async () => {
  const actions = (await import("@/lib/server/labels/actions")) as unknown as { setNote: ServerAction; readScreen: ServerAction };
  let answer: (v: unknown) => void = () => {};
  actions.setNote.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  // The read back after it takes as long as a long history does: it never comes here.
  actions.readScreen.mockImplementation(() => new Promise(() => {}));
  const got: { store: ReturnType<typeof useTabStore> | null } = { store: null };
  function Grab() {
    const store = useTabStore();
    useEffect(() => {
      got.store = store;
    });
    return null;
  }
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TabProvider initial={viewWith(1)}><Grab /></TabProvider>));
  const leave = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  await act(async () => {
    void (got.store as ReturnType<typeof useTabStore>).change({ kind: "setNote", rowId: "r", note: "hi" });
  });
  // On its way, unanswered: leaving could lose it.
  expect(leave()).toBe(true);
  await act(async () => answer({ ok: true, entry: { id: "e1" } }));
  // Answered and kept; only the screen's read is still out: nothing to lose.
  expect((got.store as ReturnType<typeof useTabStore>).getPending()).toBeGreaterThan(0);
  expect(leave()).toBe(false);
  await act(async () => root.unmount());
});
