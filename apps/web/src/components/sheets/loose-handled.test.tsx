// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { RowSheet } from "@/lib/labels/sheets";

/**
 * "It's handled" on a flag shown above a refund's or transfer's message (the
 * sheets that return early): what the save did, or why it failed, is drawn
 * there too, not lost.
 */
// Every action is a stub (a list would miss the next one added); signed out, dismissLoose refuses before it runs.
vi.mock("@/lib/server/labels/actions", () => {
  const refused = vi.fn(() => Promise.reject(new Error("Sign in first")));
  const stubs = new Map<string | symbol, unknown>();
  return new Proxy({}, {
    get: (_, name) => (name === "dismissLoose" ? refused : name === "then" ? undefined : stubs.get(name) ?? stubs.set(name, vi.fn()).get(name)),
    has: () => true,
  });
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { LinkSheet } = await import("./link-sheet");
const { SplitSheet } = await import("./split-sheet");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refund: RowSheet = {
  row: { id: "p", name: "Alex Chen", amount: 4000, date: "2026-12-17", account: "Venmo", pending: false, type: "Refund", types: ["Income", "Payback", "Refund", "Transfer"] },
  mode: "even",
  refundOf: "c",
  shares: [{ person: "me", name: "You", amount: 4000, owed: 0, open: 0, settled: [] }],
  yourShare: 4000,
  owedOnRow: 0,
  left: 4000,
  canPayBack: false,
  restIsIncome: false,
  linkedTo: [],
  loose: [
    {
      kind: "link",
      key: "loose|p|t|0",
      rowId: "p",
      item: { kind: "link", share: { rowId: "t", person: "alex" }, amount: 4000 },
      words: "Alex Chen's $40.00 payback is no longer linked: the share it paid (Ticketmaster) changed",
      note: "No total changes on its own: relink it, or say it's handled.",
      handled: { kind: "dismissLoose", rowId: "p", item: { kind: "link", share: { rowId: "t", person: "alex" }, amount: 4000 } },
    },
  ],
};

for (const [name, sheet] of [
  ["Link", <LinkSheet key="l" sheet={refund} sentAs="Alex Chen" isName match={null} balances={[]} people={[]} purchases={[]} owed={{}} />],
  ["Split", <SplitSheet key="s" sheet={refund} people={[]} />],
] as const) {
  test(`signed out, "It's handled" on a refund's ${name} sheet says to sign in again`, async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("null", { status: 200, headers: { "content-type": "application/json" } }))));
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(sheet));
    expect(el.textContent).toMatch(/This is a refund|A refund is split the way its charge is/);
    const button = [...el.querySelectorAll("button")].find((b) => b.textContent === "It's handled");
    await act(async () => button?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(el.textContent).toContain("Sign in again to save that");
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });
}
