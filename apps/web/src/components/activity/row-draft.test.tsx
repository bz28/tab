// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { DraftView } from "@/lib/labels/drafts";
import type { TabView } from "@/lib/tab/screen";
import type { ConfirmRun, TabStore } from "@/lib/tab/store";
import { TodayProvider } from "@/lib/tab/today";

vi.mock("@/lib/server/labels/actions", async (real) => Object.fromEntries(Object.keys(await real<object>()).map((n) => [n, vi.fn()])));
const { RowDraft } = await import("./row-draft");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = { id: "r", accountId: "venmo", amount: -3000, currency: "USD", name: "Jordan Lee", postedDate: "2026-12-11", pending: false, bankCategoryId: null };
const tab = { rows: [{ row, labels: { type: "Spending", categoryId: null, mode: "even", shares: [{ person: "me", amount: -3000 }] } }], drafts: [], state: { ledger: { rows: [row], people: [], labels: {}, settlements: [], startingBalances: [] }, categories: [] } } as unknown as TabView;
const draft: DraftView = { rowId: "r", draft: { answer: { kind: "justMe", rowId: "r" } }, seen: { version: "v", amount: -3000 }, status: "ready", why: null };
const run = (entries: string[]): ConfirmRun => ({ confirmed: ["r"], refused: [], changes: { months: [], owedToYou: { before: 0, after: 0 }, people: [] }, entries: entries.map((id) => ({ id }) as never) });

async function pressSave(entries: string[]) {
  const store = { confirm: vi.fn().mockResolvedValue(run(entries)), undoSave: vi.fn().mockResolvedValue({ ok: true, restored: 1 }) } as unknown as TabStore;
  const say = vi.fn();
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TodayProvider today="2026-12-31"><RowDraft tab={tab} store={store} draft={draft} say={say} fail={vi.fn()} /></TodayProvider>));
  await act(async () => (el.querySelector("[data-testid=row-draft-save]") as HTMLButtonElement).click());
  await act(async () => root.unmount());
  return { store, say };
}

test("U2 U6 Save on a payment's screen offers Undo only when it wrote history: an answer that changed nothing has nothing to put back", async () => {
  const none = await pressSave([]);
  expect(none.store.confirm).toHaveBeenCalledWith(["r"]);
  expect(none.say).toHaveBeenCalledWith("Saved", undefined);
  // Wrote one entry: Undo takes back exactly that, and puts this answer back.
  const one = await pressSave(["e1"]);
  const undo = one.say.mock.calls[0]?.[1] as () => Promise<unknown>;
  expect(typeof undo).toBe("function");
  await undo();
  expect(one.store.undoSave).toHaveBeenCalledWith(["e1"], [{ rowId: "r", draft: draft.draft }]);
});

test("U2 Discard's Undo puts the answer back as it was answered (its seen), never as the screen shows the row now", async () => {
  const store = { clearDraft: vi.fn().mockResolvedValue({ ok: true }), saveDraft: vi.fn().mockResolvedValue({ ok: true }) } as unknown as TabStore;
  const say = vi.fn();
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TodayProvider today="2026-12-31"><RowDraft tab={tab} store={store} draft={draft} say={say} fail={vi.fn()} /></TodayProvider>));
  await act(async () => (el.querySelector("[data-testid=row-draft-discard]") as HTMLButtonElement).click());
  await act(async () => root.unmount());
  expect(store.clearDraft).toHaveBeenCalledWith("r");
  await (say.mock.calls[0]?.[1] as () => Promise<unknown>)();
  expect(store.saveDraft).toHaveBeenCalledWith("r", draft.draft, draft.seen);
});
