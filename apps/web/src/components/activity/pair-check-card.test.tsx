// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

/**
 * D14 on the payment's own screen: "Still the same money?" saves one answer at a time. A second tap while the first
 * is saving sends nothing (it would be planned on the answered pair, and its refusal would replace "Saved · Undo").
 * Made-up rows.
 */
const views = {
  chase: { row: { id: "chase", name: "VENMO PAYMENT", amount: -3400 }, account: null, pairedWith: "venmo", pairCheck: { hiddenRowId: "chase", hidden: -3400, counted: -3200 } },
  venmo: { row: { id: "venmo", name: "Sam Park", amount: -3200 }, account: null, pairedWith: "chase", pairCheck: null },
  // D15: the pending Chase side never went through; the Venmo, still here, asks.
  "chase-p": { row: { id: "chase-p", name: "VENMO PAYMENT", amount: -2100, pending: true, removed: true }, account: null, pairedWith: "venmo-j", pairCheck: null },
  "venmo-j": {
    row: { id: "venmo-j", name: "Jordan Lee", amount: -2100 },
    account: null,
    pairedWith: "chase-p",
    pairCheck: { hiddenRowId: "chase-p", hidden: -2100, counted: -2100, dropped: { rowId: "chase-p", at: "2026-12-20T14:00:00.000Z" } },
  },
};
vi.mock("@/lib/tab/store", () => ({ useTabView: () => ({}), useTabStore: () => ({ change: vi.fn() }) }));
vi.mock("@/lib/tab/views", () => ({
  rowById: (_: unknown, id: keyof typeof views) => views[id],
  accountLabel: (v: { row: { id: string } }) => (v.row.id.startsWith("chase") ? "Chase Checking ··0193" : "Venmo"),
}));

const { PairCheckCard } = await import("./pair-check-card");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("D14 a double tap on Keep paired saves once; both answers wait while one saves", async () => {
  let finish: (v: { ok: true; entry: null; loose: [] }) => void = () => {};
  const onChange = vi.fn(() => new Promise<{ ok: true; entry: null; loose: [] }>((resolve) => (finish = resolve)));
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<PairCheckCard rowId="chase" onChange={onChange} />));
  expect(el.textContent).toContain("Chase Checking ··0193 shows $34.00, Venmo shows $32.00.");
  const button = (name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === name)!;
  await act(async () => {
    button("Keep paired").click();
    button("Keep paired").click();
    button("Not the same money").click();
  });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({ kind: "keepPair", hiddenRowId: "chase", amounts: { hidden: -3400, counted: -3200 } });
  await act(async () => finish({ ok: true, entry: null, loose: [] }));
  await act(async () => button("Not the same money").click());
  expect(onChange).toHaveBeenCalledTimes(2);
  root.unmount();
});

test("D15 on the side still here: it says the pending side never went through, and the answers name the pair from this card", async () => {
  const onChange = vi.fn(async () => ({ ok: true as const, entry: null, loose: [] as [] }));
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<PairCheckCard rowId="venmo-j" onChange={onChange} />));
  expect(el.querySelector('[data-testid="pair-check-amounts"]')?.textContent).toBe("Chase Checking ··0193’s pending $21.00 never went through.");
  const button = (name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === name)!;
  await act(async () => button("Keep paired").click());
  expect(onChange).toHaveBeenLastCalledWith({ kind: "keepPair", hiddenRowId: "chase-p", askedOn: "venmo-j", amounts: { hidden: -2100, counted: -2100 } });
  await act(async () => button("Not the same money").click());
  expect(onChange).toHaveBeenLastCalledWith({ kind: "unpair", hiddenRowId: "chase-p", askedOn: "venmo-j" });
  root.unmount();
});
