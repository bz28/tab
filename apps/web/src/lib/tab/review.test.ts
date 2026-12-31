import * as fc from "fast-check";
import { ME, splitEven, type Ledger, type Row } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import type { TabView } from "@/lib/server/labels/read";

import type { DraftView } from "@/lib/labels/drafts";

import { draftLine, firstCard, needs, nextCard, previousCard, queueCounts, reviewBar, reviewOrder, reviewQueue } from "./review";

const row = (id: string, day: string, amount = -1000, name = id): Row => ({
  id,
  accountId: "sapphire",
  amount,
  currency: "USD",
  name,
  postedDate: day,
  pending: false,
  bankCategoryId: null,
});

/** Enough of `readTab` for the queue: rows, To review, and the ledger. */
function tabOf(rows: Row[], toReview: string[], labeled: (l: Ledger) => Ledger = (l) => l, drafts: DraftView[] = []): TabView {
  const ledger = labeled({
    rows,
    labels: {},
    people: [
      { id: "alex", name: "Alex Chen" },
      { id: "sam", name: "Sam Park" },
    ],
    startingBalances: [],
    settlements: [],
  });
  return {
    state: { ledger, categories: [] } as unknown as TabView["state"],
    rows: rows.map((r) => ({ row: r, labels: { type: r.amount < 0 ? "Spending" : "Income", categoryId: null, mode: "even", shares: [{ person: ME, amount: r.amount }] } }) as unknown as TabView["rows"][number]),
    toReview,
    ties: {},
    pendingPicks: {},
    drafts,
  } as unknown as TabView;
}

const drafted = (rowId: string, status: DraftView["status"] = "ready"): DraftView => ({ rowId, draft: { answer: { kind: "justMe", rowId } }, status, why: status === "ready" ? null : "why" });

describe("M3 the queue: oldest first, drafts stay until confirmed, Next goes to the next card still to do", () => {
  test("M3 oldest first by purchase day, then posted day, name and id", () => {
    const tab = tabOf([row("c", "2026-12-20"), row("a", "2026-12-02", -1000, "Zed"), row("b", "2026-12-02", -500, "Alpha")], ["c", "a", "b"]);
    expect(reviewOrder(tab)).toEqual(["b", "a", "c"]);
  });

  test("R8 each card's state, and the one count: a drafted card stays in the queue; one changed underneath asks again; a dropped one is gone", () => {
    const rows = ["a", "b", "c", "d", "e"].map((id, i) => row(id, `2026-12-0${i + 1}`));
    // d left To review elsewhere but still has a draft (look again); e's draft was dropped with its row.
    const tab = tabOf(rows, ["a", "b", "c", "e"], undefined, [drafted("b"), drafted("d", "look"), drafted("e", "dropped")]);
    const queue = reviewQueue(tab);
    expect(queue.map((c) => [c.rowId, c.state])).toEqual([
      ["a", "todo"],
      ["b", "drafted"],
      ["c", "todo"],
      ["d", "look"],
      ["e", "todo"],
    ]);
    expect(queueCounts(queue)).toEqual({ left: 5, toDo: 3, drafted: 1, look: 1 });
    // Home's bar says the same count.
    expect(reviewBar(tab)).toMatchObject({ left: 5, toDo: 3, drafted: 1, look: 1 });
  });

  test("M3 Next goes to the next card still waiting, going round once; Back to the one before; the summary once all are drafted", () => {
    const rows = ["a", "b", "c", "d"].map((id, i) => row(id, `2026-12-0${i + 1}`));
    const queue = reviewQueue(tabOf(rows, ["a", "b", "c", "d"], undefined, [drafted("b")]));
    expect(firstCard(queue)).toBe("a");
    expect(nextCard(queue, "a")).toBe("c");
    expect(nextCard(queue, "d")).toBe("a");
    // A skipped card comes round again; the card you're on isn't next.
    expect(nextCard(queue, "c")).toBe("d");
    expect(previousCard(queue, "c")).toBe("b");
    expect(previousCard(queue, "a")).toBeNull();
    const all = reviewQueue(tabOf(rows, ["a", "b"], undefined, [drafted("a"), drafted("b")]));
    expect(firstCard(all)).toBeNull();
    expect(nextCard(all, "a")).toBeNull();
  });

  test("M3 any drafts and moves: every card shows once, Next never lands on a drafted card or the one you're on (random)", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const rows = ids.map((id, i) => row(id, `2026-12-0${i + 1}`));
    fc.assert(
      fc.property(fc.subarray(ids), fc.constantFrom(...ids), (draftedIds, at) => {
        const queue = reviewQueue(tabOf(rows, ids, undefined, draftedIds.map((id) => drafted(id))));
        expect(queue.map((c) => c.rowId)).toEqual(ids);
        const next = nextCard(queue, at);
        if (next) {
          expect(next).not.toBe(at);
          expect(draftedIds).not.toContain(next);
        } else expect(ids.filter((id) => id !== at && !draftedIds.includes(id))).toEqual([]);
      }),
    );
  });
});

describe("M4 Home's review bar", () => {
  test("M4 how many, about how long, and how many look like splits by M1's rule", () => {
    const rows = [row("l1", "2026-12-01", -9600, "Lilia"), row("l2", "2026-12-05", -9600, "Lilia"), row("new", "2026-12-26", -9600, "Lilia"), row("other", "2026-12-26", -500, "Shell")];
    const tab = tabOf(rows, ["new", "other"], (l) =>
      ["l1", "l2"].reduce((x, id) => {
        const r = splitEven(x, id, [ME, "alex"]);
        return r.ok ? r.value.ledger : x;
      }, l),
    );
    expect(reviewBar(tab)).toEqual({ left: 2, toDo: 2, drafted: 0, look: 0, minutes: 1, splits: 1 });
    // 18 cards, about 7 seconds each: about 2 minutes; drafted ones don't count toward the time.
    const many = Array.from({ length: 18 }, (_, i) => row(`r${i}`, "2026-12-10"));
    expect(reviewBar(tabOf(many, many.map((r) => r.id)))).toMatchObject({ left: 18, minutes: 2 });
    expect(reviewBar(tabOf(many, many.map((r) => r.id), undefined, many.slice(0, 17).map((r) => drafted(r.id))))).toMatchObject({ left: 18, drafted: 17, minutes: 1 });
  });
});

describe("R7 the summary says what each draft will do", () => {
  const rows = [row("tacos", "2026-12-10", -8000, "Los Tacos No. 1"), row("alex", "2026-12-12", 15000, "Alex Chen"), row("deposit", "2026-12-18", 50000, "Mobile deposit")];
  const tab = tabOf(rows, ["tacos", "alex", "deposit"]);
  test("R7 a split, a payback with what's left, income, a match", () => {
    expect(draftLine(tab, "tacos", { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } }, "2026")).toEqual({ group: "Splits", words: "Los Tacos No. 1 → you $40.00 · Alex $40.00" });
    expect(draftLine(tab, "alex", { answer: { kind: "link", paymentRowId: "alex", picks: [{ share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } }, "2026")).toEqual({
      group: "Paybacks",
      words: "Alex Chen → Los Tacos No. 1 $40.00 · $110.00 left",
    });
    expect(draftLine(tab, "deposit", { answer: { kind: "notPayback", paymentRowId: "deposit" } }, "2026")).toEqual({ group: "Income, transfers and refunds", words: "Mobile deposit → Income" });
    expect(draftLine(tab, "tacos", { answer: null, categoryId: null }, "2026")).toEqual({ group: "Categories", words: "Los Tacos No. 1 → No category" });
  });

  test("R7 a payback that pays two purchases of one name tells them apart by day", () => {
    const two = tabOf([...rows, row("tacos2", "2026-12-02", -6000, "Los Tacos No. 1")], ["alex"]);
    const link = { answer: { kind: "link" as const, paymentRowId: "alex", picks: [{ share: { rowId: "tacos2", person: "alex" }, amount: 3000 }, { share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } };
    expect(draftLine(two, "alex", link, "2026")?.words).toBe("Alex Chen → Los Tacos No. 1, Dec 2 $30.00, Los Tacos No. 1, Dec 10 $40.00 · $80.00 left");
  });

  test("R4 a payback needs the drafted split whose share it links, and nothing when the share is already there", () => {
    const withDraft = tabOf(rows, ["tacos", "alex"], undefined, [{ rowId: "tacos", draft: { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } }, status: "ready", why: null }]);
    const link = { answer: { kind: "link" as const, paymentRowId: "alex", picks: [{ share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } };
    expect(needs(withDraft, link)).toEqual(["tacos"]);
    expect(needs(tab, link)).toEqual([]);
  });
});
