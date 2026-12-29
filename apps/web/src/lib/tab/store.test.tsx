import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { TabView } from "@/lib/server/labels/read";

const actions = vi.hoisted(() => {
  const names = ["setType", "setCategory", "setNote", "review", "pickTie", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "readTab", "undo", "history"];
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as Record<string, ReturnType<typeof vi.fn>> & {
    review: ReturnType<typeof vi.fn>;
    undo: ReturnType<typeof vi.fn>;
    readTab: ReturnType<typeof vi.fn>;
  };
});
vi.mock("@/lib/server/labels/actions", () => actions);

const { createServerStore, StaleNotice } = await import("./store");

const view = { rows: [], toReview: [], ties: {} } as unknown as TabView;
const saved = { ok: true, entry: { id: "e1", patches: [] }, loose: [] };

beforeEach(() => vi.clearAllMocks());

test("a saved change stays saved when reading it back fails, and every screen is told to reload", async () => {
  actions.review.mockResolvedValue(saved);
  actions.undo.mockResolvedValue(saved);
  actions.readTab.mockRejectedValue(new Error("network"));
  const store = createServerStore(view);
  const told = vi.fn();
  store.subscribe(told);
  expect(store.getStale()).toBe(false);
  // Any change, an undo included: the notice is the store's, not each caller's.
  expect(await store.undo("e0")).toEqual(saved);
  expect(actions.readTab).toHaveBeenCalledTimes(2);
  expect(store.getStale()).toBe(true);
  expect(told).toHaveBeenCalled();
  expect(renderToStaticMarkup(<StaleNotice stale={store.getStale()} />)).toContain("Saved. Reload to see it.");
});

test("a saved change is read back, and the screens see the new view", async () => {
  const next = { ...view, toReview: ["x"] } as unknown as TabView;
  actions.review.mockResolvedValue(saved);
  actions.readTab.mockResolvedValue(next);
  const store = createServerStore(view);
  const result = await store.change({ kind: "review", rowId: "r" });
  expect(result).toEqual(saved);
  expect(store.getView()).toBe(next);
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
  actions.readTab.mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce(new Error("network")).mockResolvedValue(view);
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
  actions.readTab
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
  actions.readTab.mockRejectedValueOnce(new Error("network")).mockResolvedValue(view);
  const store = createServerStore(view);
  const seen: boolean[] = [];
  store.subscribe(() => seen.push(store.getStale()));
  await store.change({ kind: "review", rowId: "r" });
  expect(seen).not.toContain(true);
  expect(store.getStale()).toBe(false);
});

describe("✓ Looks right shows at once (optimistic)", () => {
  const waiting = {
    rows: [{ row: { id: "r" }, toReview: true, reviewed: false, tie: null, pendingPick: null }],
    toReview: ["r"],
    ties: {},
    pendingPicks: {},
  } as unknown as TabView;

  test("the row leaves To review before the server answers, and the saved view replaces it", async () => {
    let answer!: (result: typeof saved) => void;
    actions.review.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const next = { ...waiting, rows: [], toReview: [] } as unknown as TabView;
    actions.readTab.mockResolvedValue(next);
    const store = createServerStore(waiting);
    const pending = store.change({ kind: "review", rowId: "r" });
    expect(store.getView().toReview).toEqual([]);
    expect(store.getView().rows[0]?.toReview).toBe(false);
    answer(saved);
    await pending;
    expect(store.getView()).toBe(next);
  });

  test("the store says it's saving until the change lands, so a screen can say so", async () => {
    let answer!: (result: typeof saved) => void;
    actions.review.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    actions.readTab.mockResolvedValue(waiting);
    const store = createServerStore(waiting);
    const pending = store.change({ kind: "review", rowId: "r" });
    expect(store.getSaving()).toBe(1);
    answer(saved);
    await pending;
    expect(store.getSaving()).toBe(0);
  });

  test("saved but not loaded back: the row stays out until a later load, then the server's view wins (an Undo brings it back)", async () => {
    actions.review.mockResolvedValue(saved);
    actions.undo.mockResolvedValue(saved);
    actions.readTab.mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce(new Error("network")).mockResolvedValue(waiting);
    const store = createServerStore(waiting);
    await store.change({ kind: "review", rowId: "r" });
    expect(store.getStale()).toBe(true);
    expect(store.getView().toReview, "kept as saved").toEqual([]);
    await store.undo("e1");
    expect(store.getStale()).toBe(false);
    expect(store.getView().toReview).toEqual(["r"]);
    expect(store.getView().rows[0]?.toReview).toBe(true);
  });

  test("an error brings the row back (rollback)", async () => {
    actions.review.mockResolvedValue({ ok: false, error: "Sign in again to save that" });
    const store = createServerStore(waiting);
    const pending = store.change({ kind: "review", rowId: "r" });
    expect(store.getView().toReview).toEqual([]);
    expect(await pending).toEqual({ ok: false, error: "Sign in again to save that" });
    expect(store.getView()).toBe(waiting);
  });

  test("a row with a match to pick stays: ✓ waits for the pick", () => {
    actions.review.mockReturnValue(new Promise(() => {}));
    const tied = { ...waiting, rows: [{ ...waiting.rows[0], tie: ["x", "y"] }], ties: { r: ["x", "y"] } } as unknown as TabView;
    const store = createServerStore(tied);
    void store.change({ kind: "review", rowId: "r" });
    expect(store.getView().toReview).toEqual(["r"]);
  });
});
