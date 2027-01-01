import * as fc from "fast-check";
import { ME, NEW_YORK, splitEven, suggestSplits, type Ledger, type Row } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import type { TabView } from "@/lib/tab/screen";

import type { DraftView } from "@/lib/labels/drafts";

import { asksForCategory, draftLine, draftPeople, firstCard, linkHref, needs, nextCard, notSaved, previousCard, queueCounts, readyToSave, reviewBar, reviewOrder, reviewQueue } from "./review";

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

/** Enough of a screen's view for the queue: rows, To review, the ledger, and each card's suggestion as the server works it out. */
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
    rows: rows.map((r) => ({ row: r, labels: { type: r.amount < 0 ? "Spending" : "Income", categoryId: r.amount < 0 ? "restaurants" : null, mode: "even", shares: [{ person: ME, amount: r.amount }] } }) as unknown as TabView["rows"][number]),
    toReview,
    ties: {},
    pendingPicks: {},
    drafts,
    suggestions: suggestSplits(ledger, [...toReview, ...drafts.map((d) => d.rowId)], NEW_YORK, toReview),
  } as unknown as TabView;
}

/** The row as it was answered: the queue never reads it. */
const seen = { version: "v", amount: 0 };
const drafted = (rowId: string, status: DraftView["status"] = "ready"): DraftView => ({ rowId, draft: { answer: { kind: "justMe", rowId } }, seen, status, why: status === "ready" ? null : "why" });

describe("M3 the queue: oldest first, drafts stay until confirmed, Next goes to the next card still to do", () => {
  test("M3 oldest first by purchase day, then posted day, name and id", () => {
    const tab = tabOf([row("c", "2026-12-20"), row("a", "2026-12-02", -1000, "Zed"), row("b", "2026-12-02", -500, "Alpha")], ["c", "a", "b"]);
    expect(reviewOrder(tab)).toEqual(["b", "a", "c"]);
  });

  test("W5 a match to pick comes right before the payments it's about, not after them", () => {
    // Two $32 Venmos (Dec 19, Dec 20) and the Chase row (Dec 21) that's the same money as one of them.
    const rows = [row("before", "2026-12-18"), row("jordan", "2026-12-19", -3200, "Jordan Lee"), row("alex", "2026-12-20", -3200, "Alex Chen"), row("chase", "2026-12-21", -3200, "VENMO PAYMENT"), row("after", "2026-12-22")];
    const tab = { ...tabOf(rows, ["after", "chase", "alex", "jordan", "before"]), ties: { chase: ["jordan", "alex"] } } as TabView;
    expect(reviewOrder(tab)).toEqual(["before", "chase", "jordan", "alex", "after"]);
    // Without the tie it's in its own day's place.
    expect(reviewOrder({ ...tab, ties: {} } as TabView)).toEqual(["before", "jordan", "alex", "chase", "after"]);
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

  test("M3 any drafts and moves: every card shows once, Next never lands on a drafted card or the one you're on (random)", async () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const rows = ids.map((id, i) => row(id, `2026-12-0${i + 1}`));
    await fc.assert(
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
    // D14 a pair to check is never a split, whatever its history suggests.
    const checking = { ...tab, rows: tab.rows.map((v) => (v.row.id === "new" ? { ...v, pairCheck: { hidden: -9600, counted: -9400 } } : v)) } as TabView;
    expect(reviewBar(checking).splits).toBe(0);
    // 18 cards, about 7 seconds each: about 2 minutes; drafted ones don't count toward the time.
    const many = Array.from({ length: 18 }, (_, i) => row(`r${i}`, "2026-12-10"));
    expect(reviewBar(tabOf(many, many.map((r) => r.id)))).toMatchObject({ left: 18, minutes: 2 });
    expect(reviewBar(tabOf(many, many.map((r) => r.id), undefined, many.slice(0, 17).map((r) => drafted(r.id))))).toMatchObject({ left: 18, drafted: 17, minutes: 1 });
  });
});

describe("R7 the summary says what each draft will do", () => {
  const rows = [row("tacos", "2026-12-10", -8000, "Los Tacos No. 1"), row("alex", "2026-12-12", 15000, "Alex Chen"), row("deposit", "2026-12-18", 50000, "Mobile deposit")];
  const tab = tabOf(rows, ["tacos", "alex", "deposit"]);
  test("R7 U5 a split, a payback with what's left, income, a match: each line names its payment's amount and day", () => {
    expect(draftLine(tab, "tacos", { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } }, "2026")).toEqual({
      group: "Splits",
      what: "split 2 with Alex (you $40.00 · Alex $40.00)",
      words: "Los Tacos No. 1 −$80.00 · Dec 10 → split 2 with Alex (you $40.00 · Alex $40.00)",
    });
    expect(draftLine(tab, "alex", { answer: { kind: "link", paymentRowId: "alex", picks: [{ share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } }, "2026")).toEqual({
      group: "Paybacks",
      what: "Los Tacos No. 1 $40.00 · $110.00 left",
      words: "Alex Chen +$150.00 · Dec 12 → Los Tacos No. 1 $40.00 · $110.00 left",
    });
    expect(draftLine(tab, "deposit", { answer: { kind: "notPayback", paymentRowId: "deposit" } }, "2026")?.words).toBe("Mobile deposit +$500.00 · Dec 18 → Income");
    expect(draftLine(tab, "tacos", { answer: null, categoryId: null }, "2026")).toEqual({ group: "Categories", what: "No category", words: "Los Tacos No. 1 −$80.00 · Dec 10 → No category" });
    // None of it yours: for them; a custom split names who has a share.
    expect(draftLine(tab, "tacos", { answer: { kind: "notMine", rowId: "tacos", people: ["alex", "sam"] } }, "2026")?.what).toBe("for Alex and Sam (Alex $40.00 · Sam $40.00)");
    expect(draftLine(tab, "tacos", { answer: { kind: "splitCustom", rowId: "tacos", shares: [{ person: ME, amount: -5000 }, { person: "sam", amount: -3000 }] } }, "2026")?.what).toBe("split 2 with Sam (you $50.00 · Sam $30.00)");
  });

  test("W3 spending answered with no category goes under Still no category, saying so; a category picked or kept takes it out", () => {
    const none = { ...tab, rows: tab.rows.map((v) => ({ ...v, labels: { ...v.labels, categoryId: null } })) } as TabView;
    expect(draftLine(none, "tacos", { answer: { kind: "justMe", rowId: "tacos" } }, "2026")).toEqual({
      group: "Still no category",
      what: "just you · No category",
      words: "Los Tacos No. 1 −$80.00 · Dec 10 → just you · No category",
    });
    expect(draftLine(none, "tacos", { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] }, categoryId: null }, "2026")?.group).toBe("Still no category");
    expect(draftLine(none, "tacos", { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] }, categoryId: null }, "2026")?.what).toBe("split 2 with Alex (you $40.00 · Alex $40.00) · No category");
    // Picked one on the card: it's a split like any other.
    const withCategory = { ...none, state: { ...none.state, categories: [{ id: "food", name: "Food & drink", parentId: null, color: "amber", archived: false }] } } as TabView;
    expect(draftLine(withCategory, "tacos", { answer: { kind: "justMe", rowId: "tacos" }, categoryId: "food" }, "2026")?.group).toBe("Just you");
    // Money in never asks for one.
    expect(draftLine(none, "deposit", { answer: { kind: "notPayback", paymentRowId: "deposit" } }, "2026")?.group).toBe("Income, transfers and refunds");
  });

  test("W3 one rule for whether a card's category matters, on the card and in the summary: spending as answered", () => {
    const tacos = tab.rows.find((v) => v.row.id === "tacos");
    const deposit = tab.rows.find((v) => v.row.id === "deposit");
    if (!tacos || !deposit) throw new Error("rows");
    expect(asksForCategory(tacos, null)).toBe(true);
    expect(asksForCategory(tacos, { kind: "justMe", rowId: "tacos" })).toBe(true);
    expect(asksForCategory(tacos, { kind: "setType", rowId: "tacos", type: "Transfer" })).toBe(false);
    expect(asksForCategory({ ...tacos, labels: { ...tacos.labels, type: "Transfer" } }, null)).toBe(false);
    expect(asksForCategory(deposit, null)).toBe(false);
    // A pending pick's Neither (or a match) has no category row on its card, so the summary never asks for one either.
    const pending = { ...tacos, labels: { ...tacos.labels, categoryId: null }, pendingPick: ["a", "b"] };
    expect(asksForCategory(pending, { kind: "review", rowId: "tacos" })).toBe(false);
    expect(asksForCategory({ ...tacos, tie: ["other"] }, null)).toBe(false);
    const picked = { ...tab, rows: tab.rows.map((v) => (v.row.id === "tacos" ? pending : v)) } as TabView;
    expect(draftLine(picked, "tacos", { answer: { kind: "review", rowId: "tacos" } }, "2026")?.group).not.toBe("Still no category");
    // The summary agrees: a Transfer answer is never "Still no category".
    const none = { ...tab, rows: tab.rows.map((v) => ({ ...v, labels: { ...v.labels, categoryId: null } })) } as TabView;
    expect(draftLine(none, "tacos", { answer: { kind: "setType", rowId: "tacos", type: "Transfer" } }, "2026")?.group).toBe("Income, transfers and refunds");
  });

  test("U5 two answers on payments of one name read apart: each says its amount and day, with the year when it isn't this year", () => {
    const jordan = tabOf([row("j1", "2026-12-11", -3000, "Jordan Lee"), row("j2", "2025-12-11", -3000, "Jordan Lee")], ["j1", "j2"]);
    const justMe = (id: string) => draftLine(jordan, id, { answer: { kind: "justMe", rowId: id } }, "2026")?.words;
    expect(justMe("j1")).toBe("Jordan Lee −$30.00 · Dec 11 → just you");
    expect(justMe("j2")).toBe("Jordan Lee −$30.00 · Dec 11, 2025 → just you");
  });

  test("R7 a payback that pays two purchases of one name tells them apart by day", () => {
    const two = tabOf([...rows, row("tacos2", "2026-12-02", -6000, "Los Tacos No. 1")], ["alex"]);
    const link = { answer: { kind: "link" as const, paymentRowId: "alex", picks: [{ share: { rowId: "tacos2", person: "alex" }, amount: 3000 }, { share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } };
    expect(draftLine(two, "alex", link, "2026")?.what).toBe("Los Tacos No. 1, Dec 2 $30.00, Los Tacos No. 1, Dec 10 $40.00 · $80.00 left");
  });

  test("U4 the people an answer is about: a split's, a payback's shares (and a debt from before Tab's person), a sender of yours", () => {
    const ledger = { ...tab.state.ledger, startingBalances: [{ id: "sb", person: "sam", amount: 1000, date: "2026-11-30" }] };
    expect(draftPeople(ledger, { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } })).toEqual(["alex"]);
    expect(draftPeople(ledger, { answer: { kind: "link", paymentRowId: "alex", picks: [{ share: { rowId: "tacos", person: "alex" } }, { share: { startingBalanceId: "sb" } }] } })).toEqual(["alex", "sam"]);
    expect(draftPeople(ledger, { answer: { kind: "paidBackFor", paymentRowId: "alex", from: { person: "alex" }, picks: [] } })).toEqual(["alex"]);
    // Someone new isn't anyone yet; just you and a category are about no one.
    expect(draftPeople(ledger, { answer: { kind: "paidBackFor", paymentRowId: "alex", from: { name: "Riley" }, picks: [] } })).toEqual([]);
    expect(draftPeople(ledger, { answer: { kind: "justMe", rowId: "tacos" } })).toEqual([]);
    expect(draftPeople(ledger, { answer: null, categoryId: null })).toEqual([]);
  });

  test("U1 the cards not saved yet: drafted and look again, never to do", () => {
    const look: DraftView = { rowId: "alex", draft: { answer: { kind: "notPayback", paymentRowId: "alex" } }, seen, status: "look", why: "changed" };
    const withDrafts = tabOf(rows, ["tacos", "alex", "deposit"], undefined, [drafted("tacos"), look]);
    expect(notSaved(reviewQueue(withDrafts)).map((c) => c.rowId)).toEqual(["tacos", "alex"]);
    expect(notSaved(reviewQueue(tab))).toEqual([]);
  });

  test("U7 one Save saves every answer ready; one to look again, and a payback whose split is held back, stay with why", () => {
    const split: DraftView = { rowId: "tacos", draft: { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } }, seen, status: "ready", why: null };
    const link: DraftView = { rowId: "alex", draft: { answer: { kind: "link", paymentRowId: "alex", picks: [{ share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } }, seen, status: "ready", why: null };
    // Both ready: both go, the split with the payback that needs it.
    const ready = tabOf(rows, ["tacos", "alex"], undefined, [split, link]);
    const both = readyToSave(ready, reviewQueue(ready), "2026");
    expect(both.going.sort()).toEqual(["alex", "tacos"]);
    expect(both.lines.every((l) => l.blocked === null)).toBe(true);
    // The split changed underneath: it waits, saying why, and so does the payback that needs it.
    const looked = tabOf(rows, ["tacos", "alex"], undefined, [{ ...split, status: "look", why: "The bank changed the amount" }, link]);
    const held = readyToSave(looked, reviewQueue(looked), "2026");
    expect(held.going).toEqual([]);
    expect(held.lines.find((l) => l.rowId === "tacos")?.blocked).toBe("The bank changed the amount");
    expect(held.lines.find((l) => l.rowId === "alex")?.blocked).toMatch(/^Needs the .* split, which waits to be looked at again$/);
    // Cards with no answer are never in it.
    expect(readyToSave(tab, reviewQueue(tab), "2026")).toEqual({ lines: [], going: [] });
  });

  test("R4 a payback needs the drafted split whose share it links, and nothing when the share is already there", () => {
    const withDraft = tabOf(rows, ["tacos", "alex"], undefined, [{ rowId: "tacos", draft: { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } }, seen, status: "ready", why: null }]);
    const link = { answer: { kind: "link" as const, paymentRowId: "alex", picks: [{ share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } };
    expect(needs(withDraft, link)).toEqual(["tacos"]);
    // A dropped split makes nothing: nothing waits for it (the row screen offers no "save them together").
    const dropped = tabOf(rows, ["tacos", "alex"], undefined, [{ rowId: "tacos", draft: { answer: { kind: "splitEven", rowId: "tacos", people: [ME, "alex"] } }, seen, status: "dropped", why: "gone" }]);
    expect(needs(dropped, link)).toEqual([]);
    expect(needs(tab, link)).toEqual([]);
  });
});

describe("S17 Link on money in opens its To review card only when that card is its payback card", () => {
  test("S17 in To review as a payback: its card; out of To review: the Link sheet; asking which payment is the same money: the Link sheet", () => {
    const pay = row("pay", "2026-12-10", 3000, "Sam Park");
    const tab = tabOf([pay], ["pay"]);
    expect(linkHref(tab, "pay", "/activity/pay")).toBe("/review?row=pay");
    expect(linkHref(tabOf([pay], []), "pay", "/activity/pay")).toBe("/activity/pay/link?back=%2Factivity%2Fpay");
    const tied = { ...tab, rows: tab.rows.map((r) => ({ ...r, tie: ["other"] })), ties: { pay: ["other"] } } as TabView;
    expect(linkHref(tied, "pay", "/activity/pay")).toBe("/activity/pay/link?back=%2Factivity%2Fpay");
    const pending = { ...tab, rows: tab.rows.map((r) => ({ ...r, pendingPick: ["a", "b"] })), pendingPicks: { pay: ["a", "b"] } } as TabView;
    expect(linkHref(pending, "pay", "/activity/pay")).toBe("/activity/pay/link?back=%2Factivity%2Fpay");
  });
});
