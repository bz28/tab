import { beforeEach, expect, test, vi } from "vitest";

import type { TabView } from "@/lib/server/labels/read";

const actions = vi.hoisted(() => {
  const names = ["setType", "setCategory", "setNote", "review", "pairTransfer", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "readTab", "undo", "history"];
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as Record<string, ReturnType<typeof vi.fn>> & {
    review: ReturnType<typeof vi.fn>;
    readTab: ReturnType<typeof vi.fn>;
  };
});
vi.mock("@/lib/server/labels/actions", () => actions);

const { createServerStore } = await import("./store");

const view = { rows: [], toReview: [], ties: {} } as unknown as TabView;
const saved = { ok: true, entry: { id: "e1", patches: [] }, loose: [] };

beforeEach(() => vi.clearAllMocks());

test("a saved change stays saved when reading it back fails: the screen says to reload, not to try again", async () => {
  actions.review.mockResolvedValue(saved);
  actions.readTab.mockRejectedValue(new Error("network"));
  const result = await createServerStore(view).change({ kind: "review", rowId: "r" });
  expect(result).toMatchObject({ ok: true, note: "Saved. Reload to see it." });
  expect(actions.readTab).toHaveBeenCalledTimes(2);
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
