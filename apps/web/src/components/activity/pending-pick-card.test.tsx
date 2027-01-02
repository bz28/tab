// @vitest-environment happy-dom
import { ME } from "@tab/ledger";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

/**
 * D15: the pending pick's card says, for each pair, that this charge counts twice until you pick: only where the pair
 * was turned around (its dropped row hidden behind the side still here), by the same rule as the mark (`twicePairs`).
 * Made-up rows.
 */
const row = (id: string, name: string, extra: object = {}) => ({ id, accountId: "a", amount: -8200, currency: "USD", name, postedDate: "2026-12-12", pending: false, bankCategoryId: null, ...extra });
const rows = {
  post: row("post", "Alex Chen"),
  venmo: row("venmo", "Alex Chen", { pending: true, removed: true }),
  chase: row("chase", "Online payment"),
};
let tab: unknown;
const view = (id: keyof typeof rows) => ({ row: rows[id], date: "2026-12-12", labels: { type: "Spending", shares: [{ person: ME, amount: -8200 }] } });
vi.mock("@/lib/tab/store", () => ({ useTabView: () => tab, useTabStore: () => ({ change: vi.fn(), pickPending: vi.fn() }) }));
vi.mock("@/lib/tab/today", () => ({ useThisYear: () => "2026" }));
vi.mock("@/lib/tab/views", () => ({ rowById: (_: unknown, id: keyof typeof rows) => (rows[id] ? view(id) : undefined), accountLabel: () => "Venmo" }));

const { PendingPickCard } = await import("./pending-pick-card");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = async (chase: object) => {
  tab = { pendingPicks: { post: ["venmo"] }, state: { pairs: { venmo: "chase" }, ledger: { rows: [rows.post, rows.venmo, { ...rows.chase, ...chase }], people: [], labels: {}, settlements: [] } } };
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<PendingPickCard rowId="post" />));
  const words = [...el.querySelectorAll('[data-testid="counts-twice-words"]')].map((p) => p.textContent);
  root.unmount();
  return words;
};

test("D15 a turned pair: the card says this charge counts twice, here and as the side still here", async () => {
  expect(await render({})).toEqual(["Until you pick, it counts twice: here and as Online payment, which you paired with the pending Alex Chen."]);
});

test("D15 both sides of the pair dropped: nothing counts twice, and the card says nothing of it", async () => {
  expect(await render({ pending: true, removed: true })).toEqual([]);
});
