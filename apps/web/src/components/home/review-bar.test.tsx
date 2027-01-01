// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

// T9: a big queue's counts all have their commas, on one line.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/tab/store", () => ({ useTabView: () => ({}) }));
const bar = vi.hoisted(() => ({ value: { left: 2_491, toDo: 1_234, drafted: 1_200, look: 34, minutes: 1_500, splits: 1_001 } }));
vi.mock("@/lib/tab/review", async (real) => ({ ...(await real<object>()), reviewBar: () => bar.value }));
const { ReviewBar } = await import("./review-bar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render() {
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<ReviewBar />));
  const text = el.textContent ?? "";
  await act(async () => root.unmount());
  return text;
}

test("T9 Home's review bar writes every count with its commas", async () => {
  const text = await render();
  expect(text).toContain("1,234 not saved yet");
  expect(text).toContain("1,234 to do");
  expect(text).toContain("34 to look at again");
  expect(text).not.toMatch(/\d{4}/);
  bar.value = { ...bar.value, drafted: 0, look: 0 };
  const waiting = await render();
  expect(waiting).toContain("2,491 to review");
  expect(waiting).toContain("About 1,500 minutes");
  expect(waiting).toContain("1,001 look like splits");
});
