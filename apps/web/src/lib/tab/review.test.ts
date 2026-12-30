import * as fc from "fast-check";
import { ME, splitEven, type Ledger, type Row } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import type { TabView } from "@/lib/server/labels/read";

import { cardsLeft, finish, newRun, progress, reviewBar, reviewOrder, skip, splitWords, tally, undone, withServer, type DoneCard } from "./review";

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
function tabOf(rows: Row[], toReview: string[], labeled: (l: Ledger) => Ledger = (l) => l): TabView {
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
    state: { ledger } as TabView["state"],
    rows: rows.map((r) => ({ row: r }) as TabView["rows"][number]),
    toReview,
    ties: {},
    pendingPicks: {},
  } as unknown as TabView;
}

const card = (rowId: string, kind: DoneCard["kind"] = "other", at = 0): DoneCard => ({ rowId, entryId: null, kind, words: "", at });

describe("M3 the queue: oldest first, skipped at the end, and coming back starts at the first card left", () => {
  test("M3 oldest first by purchase day, then posted day, name and id", () => {
    const tab = tabOf([row("c", "2026-12-20"), row("a", "2026-12-02", -1000, "Zed"), row("b", "2026-12-02", -500, "Alpha")], ["c", "a", "b"]);
    expect(reviewOrder(tab)).toEqual(["b", "a", "c"]);
  });

  test("M3 done cards leave; skipped come round at the end, in the order skipped; Undo puts a card back in its place", () => {
    const order = ["a", "b", "c", "d"];
    let run = newRun(1);
    run = skip(run, "a");
    run = finish(run, card("b"));
    run = skip(run, "c");
    expect(cardsLeft(order, run)).toEqual(["d", "a", "c"]);
    // Skipped again: to the very back.
    run = skip(run, "a");
    expect(cardsLeft(order, run)).toEqual(["d", "c", "a"]);
    // "i of N" counts the cards done this run.
    expect(progress(run, cardsLeft(order, run), "d")).toEqual({ at: 2, of: 4 });
    // Undone: back in the line once the server says so (its row is back in To review), where it was.
    run = undone(run, "b", "b: reviewed", 2);
    expect(cardsLeft(order, withServer(run, order))).toEqual(["b", "d", "c", "a"]);
  });

  test("M3 a card done elsewhere (it left To review) just isn't there; one that came back is", () => {
    const run = finish(newRun(1), card("a"));
    expect(cardsLeft(["b"], run)).toEqual(["b"]);
    expect(cardsLeft(["a", "b"], withServer(run, ["a", "b"]))).toEqual(["a", "b"]);
  });

  test("M3 an undo never takes a card out of the run by itself: one an earlier change still checks (its category saved) stays done, can't be undone twice, and isn't a split", () => {
    let run = finish(newRun(1), card("a", "split"));
    run = undone(run, "a", "a: reviewed", 5);
    // The server still has it reviewed (not in To review): counted, no entry to undo again.
    const live = withServer(run, ["b"]);
    expect(live.done).toEqual([{ rowId: "a", entryId: null, kind: "other", words: "a: reviewed", at: 5 }]);
    expect(cardsLeft(["b"], live)).toEqual(["b"]);
    expect(tally(live)).toMatchObject({ reviewed: 1, splits: 0 });
  });

  test("M3 any run of skips and saves: every card still waiting shows exactly once, none done comes back, and position never passes the total (random)", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const step = fc.oneof(
      fc.record({ kind: fc.constant("skip" as const), id: fc.constantFrom(...ids) }),
      fc.record({ kind: fc.constant("finish" as const), id: fc.constantFrom(...ids) }),
      fc.record({ kind: fc.constant("undone" as const), id: fc.constantFrom(...ids) }),
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), (steps) => {
        let run = newRun(1);
        for (const s of steps) run = s.kind === "skip" ? skip(run, s.id) : s.kind === "finish" ? finish(run, card(s.id)) : withServer(undone(run, s.id, "", 0), ids.filter((id) => id === s.id));
        const left = cardsLeft(ids, run);
        const done = new Set(run.done.map((d) => d.rowId));
        expect(new Set(left).size).toBe(left.length);
        expect([...left, ...done].sort()).toEqual([...ids].sort());
        const { at, of } = progress(run, left, left[0] ?? null);
        expect(of).toBe(ids.length);
        expect(at).toBeLessThanOrEqual(of);
        // Unskipped cards keep the month's order ahead of the skipped ones.
        const unskipped = left.filter((id) => !run.skipped.includes(id));
        expect(unskipped).toEqual(ids.filter((id) => unskipped.includes(id)));
        expect(left.slice(0, unskipped.length)).toEqual(unskipped);
      }),
    );
  });

  test("M3 a card whose change was undone elsewhere (back in To review) is back in the line, and not counted done", () => {
    const run = finish(finish(newRun(1), card("a", "split")), card("b"));
    // The server says a is back in To review (undone from its row's history); b is still done.
    const live = withServer(run, ["a", "c"]);
    expect(live.done.map((d) => d.rowId)).toEqual(["b"]);
    expect(cardsLeft(["a", "c"], live)).toEqual(["a", "c"]);
    expect(progress(live, cardsLeft(["a", "c"], live), "a")).toEqual({ at: 2, of: 3 });
    expect(tally(live)).toMatchObject({ reviewed: 1, splits: 0 });
    // Nothing back: the same run.
    expect(withServer(run, ["c"])).toBe(run);
  });

  test("M3 All caught up counts what the run did, and how long it took (at least a minute)", () => {
    let run = newRun(1_000);
    run = finish(run, card("a", "split", 61_000));
    run = finish(run, card("b", "payback", 150_000));
    run = finish(run, card("c", "other", 200_000));
    expect(tally(run)).toEqual({ minutes: 3, reviewed: 3, splits: 1, paybacks: 1 });
    expect(tally(finish(newRun(1_000), card("a", "other", 2_000))).minutes).toBe(1);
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
    expect(reviewBar(tab)).toEqual({ count: 2, minutes: 1, splits: 1 });
    // 18 cards, about 7 seconds each: about 2 minutes.
    const many = Array.from({ length: 18 }, (_, i) => row(`r${i}`, "2026-12-10"));
    expect(reviewBar(tabOf(many, many.map((r) => r.id)))).toEqual({ count: 18, minutes: 2, splits: 0 });
  });
});

describe("the undo bar names the change", () => {
  const names: Record<string, string> = { alex: "Alex Chen", sam: "Sam Park" };
  const nameOf = (p: string) => names[p] ?? "You";
  test("M5 an even split, custom amounts, not mine, and just you", () => {
    expect(splitWords("Lilia", [{ person: ME, amount: -3200 }, { person: "alex", amount: -3200 }, { person: "sam", amount: -3200 }], nameOf)).toBe("Lilia split 3 ways · Alex and Sam owe $32.00 each");
    expect(splitWords("Lilia", [{ person: ME, amount: -4000 }, { person: "alex", amount: -2800 }, { person: "sam", amount: -2800 }], nameOf)).toBe("Lilia split 3 ways · Alex and Sam owe $28.00 each");
    expect(splitWords("Lilia", [{ person: ME, amount: -4000 }, { person: "alex", amount: -3000 }, { person: "sam", amount: -2600 }], nameOf)).toBe("Lilia split 3 ways · Alex owes $30.00, Sam owes $26.00");
    expect(splitWords("Lilia", [{ person: "alex", amount: -9600 }], nameOf)).toBe("Lilia: not yours · Alex owes $96.00");
    expect(splitWords("Lilia", [{ person: ME, amount: -9600 }], nameOf)).toBe("Lilia: just you");
  });
});
