import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

import type { TabView } from "@/lib/server/labels/read";

vi.mock("@/lib/server/labels/actions", () =>
  Object.fromEntries(
    ["setType", "setCategory", "setNote", "review", "splitEven", "splitCustom", "justMe", "notMine", "link", "notPayback", "paidBackFor", "refund", "createPerson", "pickTie", "createCategory", "renameCategory", "setParent", "setColor", "archiveCategory", "mergeCategory", "mapBankCategory", "readTab", "undo", "history", "saveDraft", "clearDraft", "readDrafts", "previewConfirm", "confirm", "pickPending"].map((n) => [n, vi.fn()]),
  ),
);
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

const { TabProvider } = await import("@/lib/tab/store");
const { AllCaughtUp } = await import("./summary");

const view = { rows: [], toReview: [], ties: {}, drafts: [], owedToYou: { total: 0, byPerson: {} } } as unknown as TabView;

test("M7 All caught up still says when Tab didn't hear back from Confirm, as an alert", () => {
  const html = renderToStaticMarkup(
    <TabProvider initial={view}>
      <AllCaughtUp confirmed={null} note="Tab didn't hear back from Confirm, and can't check right now. Reload to see what was saved." />
    </TabProvider>,
  );
  expect(html).toContain('role="alert"');
  expect(html).toContain("Tab didn&#x27;t hear back from Confirm");
});
