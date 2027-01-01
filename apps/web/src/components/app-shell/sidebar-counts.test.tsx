// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

// T8: the sidebar's counts have their commas.
vi.mock("next/navigation", () => ({ usePathname: () => "/activity", useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => ["activity"] }));
vi.mock("@/lib/tab/store", () => ({ useTabView: () => ({}) }));
const cards = Array.from({ length: 2_491 }, (_, i) => ({ rowId: `r${i}`, state: i < 1_200 ? "drafted" : "todo", draft: i < 1_200 ? { status: "ready" } : null }));
vi.mock("@/lib/tab/review", async (real) => ({ ...(await real<object>()), reviewQueue: () => cards }));
const { Sidebar } = await import("./nav");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("T8 the sidebar's To review count and its not-saved line have their commas", async () => {
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<Sidebar />));
  expect(el.querySelector("[data-testid=nav-review-count]")?.textContent).toBe("2,491");
  expect(el.querySelector("[data-testid=nav-not-saved]")?.textContent).toBe("1,200 not saved");
  await act(async () => root.unmount());
});
