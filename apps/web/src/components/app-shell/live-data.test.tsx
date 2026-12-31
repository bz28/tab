// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { TabView } from "@/lib/server/labels/read";
import type { Freshness } from "@/lib/server/plaid/status";

/**
 * The screens refresh on their own when the server's stamp moves, but never while a change of yours is on its
 * way: a To review draft save included, or a refresh would start a new store that never sees its answer (M7).
 */

let finishSave: (v: unknown) => void = () => {};
vi.mock("@/lib/server/labels/actions", () => ({
  ...Object.fromEntries(
    ["setType", "setCategory", "setNote", "review", "splitEven", "splitCustom", "justMe", "notMine", "link", "notPayback", "paidBackFor", "refund", "createPerson", "pickTie", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "readTab", "undo", "history", "clearDraft", "previewConfirm", "confirm", "pickPending", "readDrafts"].map((n) => [n, vi.fn()]),
  ),
  saveDraft: vi.fn(() => new Promise((resolve) => (finishSave = resolve))),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { TabProvider, useTabStore } = await import("@/lib/tab/store");
const { LiveData } = await import("./live-data");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const view = {
  rows: [{ row: { id: "r", amount: -1000 } }],
  state: { ledger: { rows: [{ id: "r", amount: -1000 }], labels: {}, settlements: [] }, reviewed: {}, pairs: {} },
  toReview: ["r"],
  ties: {},
  drafts: [],
} as unknown as TabView;
const fresh = { stamp: "a", pulling: [] } as unknown as Freshness;

test("M7 a background refresh waits while a draft save is on its way", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ stamp: "b", pulling: [] }) })));
  const got: { store: ReturnType<typeof useTabStore> | null } = { store: null };
  function Grab() {
    const store = useTabStore();
    useEffect(() => {
      got.store = store;
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <TabProvider initial={view}>
        <Grab />
        <LiveData fresh={fresh} />
      </TabProvider>,
    ),
  );
  const saved = (got.store as ReturnType<typeof useTabStore>).saveDraft("r", { answer: { kind: "justMe", rowId: "r" } });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(refresh).not.toHaveBeenCalled();
  await act(async () => {
    finishSave({ ok: true, draft: { rowId: "r", draft: { answer: { kind: "justMe", rowId: "r" } }, status: "ready", why: null } });
    await saved;
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(refresh).toHaveBeenCalled();
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
