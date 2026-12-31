// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { TabView } from "@/lib/server/labels/read";

vi.mock("@/lib/server/labels/actions", () =>
  Object.fromEntries(
    ["setType", "setCategory", "setNote", "review", "splitEven", "splitCustom", "justMe", "notMine", "link", "notPayback", "paidBackFor", "refund", "paidInCash", "onMe", "pairTransfer", "unpair", "createPerson", "pickTie", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "readTab", "undo", "history"].map((n) => [n, vi.fn()]),
  ),
);
const { TabProvider, useTabView } = await import("./store");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const viewWith = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => ({ id: i })), toReview: [], ties: {}, drafts: [] }) as unknown as TabView;

function Count() {
  return <span>{useTabView().rows.length} rows</span>;
}

test("a new view from the server (router.refresh after Accounts deletes rows) replaces the old one", async () => {
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<TabProvider initial={viewWith(27)}><Count /></TabProvider>));
  expect(el.textContent).toContain("27 rows");
  await act(async () => root.render(<TabProvider initial={viewWith(20)}><Count /></TabProvider>));
  expect(el.textContent).toContain("20 rows");
  await act(async () => root.unmount());
});
