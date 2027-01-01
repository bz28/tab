// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { RowSheet } from "@/lib/labels/sheets";

/**
 * S7 the Split sheet's people picker: an Add the write path refuses says why once, under the search where it was
 * tapped, never again in the sheet's notice.
 */
const refused = { ok: false, error: "Keep the name under 40 characters" } as const;
vi.mock("@/lib/server/labels/actions", () => {
  const stubs = new Map<string | symbol, unknown>([
    ["createPerson", vi.fn(() => Promise.resolve(refused))],
    // The preview stays out: nothing here waits on it.
    ["preview", vi.fn(() => new Promise(() => undefined))],
  ]);
  return new Proxy({}, {
    get: (_, name) => (name === "then" ? undefined : stubs.get(name) ?? stubs.set(name, vi.fn()).get(name)),
    has: () => true,
  });
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { SplitSheet } = await import("./split-sheet");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fake data only.
const dinner: RowSheet = {
  row: { id: "d", name: "Los Tacos No. 1", amount: -9000, date: "2026-12-10", account: "Sapphire", pending: false, type: "Spending", types: ["Spending", "Transfer"] },
  mode: "even",
  refundOf: null,
  shares: [{ person: "me", name: "You", amount: -9000, owed: 0, open: 0, settled: [] }],
  yourShare: -9000,
  owedOnRow: 0,
  left: null,
  canPayBack: false,
  restIsIncome: false,
  linkedTo: [],
  loose: [],
};

test("S7 a refused Add on the Split sheet says why once, under the search", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<SplitSheet sheet={dinner} people={[{ id: "alex", name: "Alex Chen" }]} />));
  const search = el.querySelector<HTMLInputElement>('input[aria-label="Find someone"]');
  if (!search) throw new Error("no search");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "Riley Fox");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const add = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("as a new person"));
  await act(async () => add?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  expect(el.textContent?.split(refused.error).length).toBe(2);
  expect(el.querySelector('[role="alert"]')?.textContent).toBe(refused.error);
  await act(async () => root.unmount());
  el.remove();
});

test("W10 the Split sheet's faces sit where To review's sitting froze them, not where a Save since moved them", async () => {
  window.sessionStorage.setItem("tab.review-session", JSON.stringify({ skipped: [], faces: ["sam", "alex"] }));
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  // Today's order (the server's) has Alex first; the sitting froze Sam first.
  await act(async () => root.render(<SplitSheet sheet={dinner} people={[{ id: "alex", name: "Alex Chen" }, { id: "sam", name: "Sam Park" }]} />));
  const faces = [...el.querySelectorAll("[data-face]")].map((f) => f.getAttribute("aria-label"));
  expect(faces).toEqual(["You", "Sam Park", "Alex Chen"]);
  await act(async () => root.unmount());
  el.remove();
  window.sessionStorage.removeItem("tab.review-session");
});
