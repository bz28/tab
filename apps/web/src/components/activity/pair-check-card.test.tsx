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
  chase: { row: { id: "chase", name: "VENMO PAYMENT", amount: -3400 }, account: null, pairedWith: "venmo", pairCheck: { hidden: -3400, counted: -3200 } },
  venmo: { row: { id: "venmo", name: "Sam Park", amount: -3200 }, account: null, pairedWith: "chase", pairCheck: null },
};
vi.mock("@/lib/tab/store", () => ({ useTabView: () => ({}), useTabStore: () => ({ change: vi.fn() }) }));
vi.mock("@/lib/tab/views", () => ({
  rowById: (_: unknown, id: keyof typeof views) => views[id],
  accountLabel: (v: { row: { id: string } }) => (v.row.id === "chase" ? "Chase Checking ··0193" : "Venmo"),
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
