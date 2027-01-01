import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  fillShares,
  linkToShares,
  looksLikeSplit,
  ME,
  NEW_YORK,
  senderMatch,
  senderOf,
  splitEven,
  suggestPayback,
  suggestSplits,
  sum,
  type Ledger,
  type Row,
} from "../src";
import { ledgerOf, must, row } from "./helpers";

/** Splits each row evenly with you and the people named. */
function splitAll(ledger: Ledger, splits: [string, string[]][]): Ledger {
  return splits.reduce((l, [id, people]) => must(splitEven(l, id, [ME, ...people])).ledger, ledger);
}

const lilia = (id: string, day: string, extra: Partial<Row> = {}) => row({ id, amount: -9600, name: "Lilia", postedDate: day, ...extra });

describe("M1 who to suggest on a money-out card", () => {
  test("M1 pre-ticks only someone you split this same merchant with on 2 or more other rows, and says how many", () => {
    const l = splitAll(ledgerOf([lilia("a", "2026-12-01"), lilia("b", "2026-12-05"), lilia("c", "2026-12-09"), lilia("new", "2026-12-26")]), [
      ["a", ["alex", "sam"]],
      ["b", ["alex"]],
      ["c", ["alex"]],
    ]);
    const s = suggestSplits(l, ["new"], NEW_YORK, ["new"]).new;
    expect(s?.ticked).toEqual([{ person: "alex", times: 3, of: 3 }]);
    // Sam once at Lilia: ranked, not ticked.
    expect(s?.order).toEqual(["alex", "sam", "jordan"]);
    expect(looksLikeSplit(s)).toBe(true);
  });

  test("M1 one past split, another merchant, or the row's own split never pre-ticks", () => {
    const l = splitAll(
      ledgerOf([lilia("a", "2026-12-01"), row({ id: "bar", amount: -3000, name: "Bar Goto" }), row({ id: "bar2", amount: -3000, name: "Bar Goto" }), lilia("new", "2026-12-26")]),
      [
        ["a", ["sam"]],
        ["bar", ["sam"]],
        ["bar2", ["sam"]],
        ["new", ["sam"]],
      ],
    );
    const s = suggestSplits(l, ["new"], NEW_YORK, ["new"]).new;
    expect(s?.ticked).toEqual([]);
    expect(looksLikeSplit(s)).toBe(false);
    // Sam still leads the faces: you split with them most.
    expect(s?.order[0]).toBe("sam");
  });

  test("M1 the bank's spelling doesn't matter, but the name does: 'LILIA ' is Lilia, 'Lilia Bar' isn't", () => {
    const l = splitAll(ledgerOf([lilia("a", "2026-12-01", { name: "LILIA " }), lilia("b", "2026-12-02", { name: "Lilia Bar" }), lilia("c", "2026-12-03"), lilia("new", "2026-12-26")]), [
      ["a", ["jordan"]],
      ["b", ["jordan"]],
      ["c", ["jordan"]],
    ]);
    expect(suggestSplits(l, ["new"], NEW_YORK, ["new"]).new?.ticked).toEqual([{ person: "jordan", times: 2, of: 2 }]);
  });

  test("W4 a place you mostly go alone isn't a split: 3 splits with Jordan among 8 Sweetgreen visits don't pre-tick him", () => {
    const sweetgreen = (id: string, day: string, amount = -1745) => row({ id, amount, name: "Sweetgreen", postedDate: day });
    const solo = Array.from({ length: 5 }, (_, i) => sweetgreen(`solo${i}`, `2026-11-0${i + 1}`));
    const big = [sweetgreen("d1", "2026-11-10", -9000), sweetgreen("d2", "2026-11-17", -9000), sweetgreen("d3", "2026-11-24", -9000)];
    const l = splitAll(ledgerOf([...solo, ...big, sweetgreen("new", "2026-12-28")]), [
      ["d1", ["jordan"]],
      ["d2", ["jordan"]],
      ["d3", ["jordan"]],
    ]);
    const s = suggestSplits(l, ["new"], NEW_YORK, ["new"]).new;
    expect(s?.ticked).toEqual([]);
    expect(looksLikeSplit(s)).toBe(false);
    // Still first among the faces: you split with Jordan most.
    expect(s?.order[0]).toBe("jordan");
    // Most of your Sweetgreen rows with him (3 of 5): ticked, and it says of how many.
    const mostly = splitAll(ledgerOf([...solo.slice(0, 2), ...big, sweetgreen("new", "2026-12-28")]), [
      ["d1", ["jordan"]],
      ["d2", ["jordan"]],
      ["d3", ["jordan"]],
    ]);
    expect(suggestSplits(mostly, ["new"], NEW_YORK, ["new"]).new?.ticked).toEqual([{ person: "jordan", times: 3, of: 5 }]);
    // Half isn't most: 3 of 6 doesn't tick.
    const half = splitAll(ledgerOf([...solo.slice(0, 3), ...big, sweetgreen("new", "2026-12-28")]), [
      ["d1", ["jordan"]],
      ["d2", ["jordan"]],
      ["d3", ["jordan"]],
    ]);
    expect(suggestSplits(half, ["new"], NEW_YORK, ["new"]).new?.ticked).toEqual([]);
  });

  test("W4 a row never weighs against itself, in To review or not (the Split sheet on a row you already answered)", () => {
    const l = splitAll(ledgerOf([lilia("a", "2026-11-01"), lilia("b", "2026-11-02"), lilia("solo", "2026-11-03"), lilia("x", "2026-12-26"), row({ id: "s1", amount: -1000, name: "Shell" }), row({ id: "s2", amount: -1000, name: "Shell" }), row({ id: "s3", amount: -1000, name: "Shell" })]), [
      ["a", ["alex"]],
      ["b", ["alex"]],
      ["s1", ["sam"]],
      ["s2", ["sam"]],
      ["s3", ["sam"]],
    ]);
    const answered = suggestSplits(l, ["x"], NEW_YORK, []).x;
    expect(answered?.ticked).toEqual([{ person: "alex", times: 2, of: 3 }]);
    expect(answered).toEqual(suggestSplits(l, ["x"], NEW_YORK, ["x"]).x);
    // Sam is on more splits overall, but Alex is ticked here, so Alex leads the faces.
    expect(answered?.order[0]).toBe("alex");
  });

  test("W4 rows still in To review aren't evidence you went alone: only answered rows weigh against a split", () => {
    const sweetgreen = (id: string, day: string) => row({ id, amount: -1745, name: "Sweetgreen", postedDate: day });
    const waiting = Array.from({ length: 5 }, (_, i) => sweetgreen(`wait${i}`, `2026-12-0${i + 1}`));
    const l = splitAll(ledgerOf([sweetgreen("d1", "2026-11-10"), sweetgreen("d2", "2026-11-17"), ...waiting, sweetgreen("new", "2026-12-28")]), [
      ["d1", ["jordan"]],
      ["d2", ["jordan"]],
    ]);
    const asked = ["new", ...waiting.map((w) => w.id)];
    expect(suggestSplits(l, asked, NEW_YORK, asked).new?.ticked).toEqual([{ person: "jordan", times: 2, of: 2 }]);
    // Asked about one row (the Split sheet) or all of them (the card): the same To review, the same answer.
    expect(suggestSplits(l, ["new"], NEW_YORK, asked).new).toEqual(suggestSplits(l, asked, NEW_YORK, asked).new);
    // Answered as just you (out of To review), the same five weigh against him.
    expect(suggestSplits(l, ["new"], NEW_YORK, ["new"]).new?.ticked).toEqual([]);
  });

  test("M1 the rest are ranked by how often, then how recently you split with them", () => {
    const l = splitAll(
      ledgerOf([
        row({ id: "x1", amount: -1000, postedDate: "2026-12-01" }),
        row({ id: "x2", amount: -1000, postedDate: "2026-12-02" }),
        row({ id: "x3", amount: -1000, postedDate: "2026-12-20" }),
        row({ id: "new", amount: -1000, postedDate: "2026-12-26", name: "Somewhere new" }),
      ]),
      [
        ["x1", ["sam"]],
        ["x2", ["alex"]],
        ["x3", ["alex", "jordan"]],
      ],
    );
    // Alex twice; Jordan once, Dec 20; Sam once, Dec 1.
    expect(suggestSplits(l, ["new"], NEW_YORK, ["new"]).new?.order).toEqual(["alex", "jordan", "sam"]);
  });

  test("M1 money in, refunds, rows the bank dropped and $0 shares aren't splits", () => {
    const l = splitAll(
      ledgerOf([lilia("gone", "2026-12-01", { removed: true }), lilia("gone2", "2026-12-02", { removed: true }), lilia("new", "2026-12-26"), row({ id: "in", amount: 5000 })]),
      [
        ["gone", ["alex"]],
        ["gone2", ["alex"]],
      ],
    );
    const out = suggestSplits(l, ["new", "in"], NEW_YORK, ["new", "in"]);
    expect(out.new?.ticked).toEqual([]);
    expect(out.in).toBeUndefined();
  });

  test("M1 the same ledger always suggests the same people (random ledgers)", async () => {
    const people = ["alex", "sam", "jordan"];
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.constantFrom("Lilia", "Bar Goto", "Shell"), fc.integer({ min: 1, max: 28 }), fc.subarray(people, { minLength: 1 })), { maxLength: 12 }),
        (rows) => {
          const ledger = splitAll(
            ledgerOf([
              ...rows.map(([name, d], i) => row({ id: `r${i}`, amount: -1200, name, postedDate: `2026-12-${String(d).padStart(2, "0")}` })),
              lilia("new", "2026-12-30"),
            ]),
            rows.map(([, , p], i) => [`r${i}`, p]),
          );
          const a = suggestSplits(ledger, ["new"], NEW_YORK, ["new"]).new;
          const b = suggestSplits({ ...ledger, rows: [...ledger.rows] }, ["new"], NEW_YORK, ["new"]).new;
          expect(a).toEqual(b);
          // Everyone shows once; the ticked lead; each tick has 2+ Lilia splits behind it, more than half of the Lilia rows.
          expect([...(a?.order ?? [])].sort()).toEqual([...people].sort());
          expect(a?.order.slice(0, a.ticked.length)).toEqual(a?.ticked.map((t) => t.person));
          for (const t of a?.ticked ?? []) {
            const times = rows.filter(([name, , p]) => name === "Lilia" && p.includes(t.person)).length;
            expect(t.times).toBe(times);
            expect(times).toBeGreaterThanOrEqual(2);
            expect(t.of).toBe(rows.filter(([name]) => name === "Lilia").length);
            expect(times * 2).toBeGreaterThan(t.of);
          }
        },
      ),
    );
  });
});

describe("M2 who's paying you back on a money-in card", () => {
  const charges = () =>
    splitAll(
      ledgerOf([
        row({ id: "lilia", amount: -9600, name: "Lilia", postedDate: "2026-12-26" }),
        row({ id: "tix", amount: -15000, name: "Ticketmaster", postedDate: "2026-12-27" }),
        row({ id: "old", amount: -2000, name: "Shell", postedDate: "2026-12-02" }),
        row({ id: "pay", amount: 7800, name: "Alex Chen", postedDate: "2026-12-28" }),
        row({ id: "zelle", amount: 7800, name: "Zelle from Alex Chen", postedDate: "2026-12-28" }),
      ]),
      [
        ["lilia", ["alex", "sam"]],
        ["tix", ["alex", "sam"]],
        ["old", ["alex"]],
      ],
    );

  test("M2 X2 the sender by exact name: their open shares, newest first, and nothing ticked for you", () => {
    const l = charges();
    const s = suggestPayback(l, "pay", NEW_YORK);
    expect(s?.person).toBe("alex");
    expect(s?.shares.map((x) => [("rowId" in x.share && x.share.rowId) || "", x.open])).toEqual([
      ["tix", 5000],
      ["lilia", 3200],
      ["old", 1000],
    ]);
    // No tick by date or by amount: a suggestion carries the shares, never a pick (Ben, Dec 31: "dont do suggestions yet").
    expect(s).not.toHaveProperty("ticked");
    // What you tick fills in the list's order: $78 is Ticketmaster's $50, then $28 of Lilia's $32.
    const fill = fillShares(s?.shares ?? [], (x) => "rowId" in x.share && x.share.rowId !== "old", s?.budget ?? 0);
    expect(fill.picks.map((p) => p.amount)).toEqual([5000, 2800]);
    expect(fill.leftOver).toBe(0);
  });

  test("M2 no exact name, or two people with that name: no one is guessed", () => {
    const l = charges();
    expect(suggestPayback(l, "zelle", NEW_YORK)?.person).toBeNull();
    const twins: Ledger = { ...l, people: [...l.people, { id: "alex2", name: "alex chen" }] };
    const pay = l.rows.find((r) => r.id === "pay");
    expect(pay && senderOf(twins, pay)).toBeNull();
  });

  test("M2 you pick who it's from, and only their shares come up; unticking one leaves it over", () => {
    const l = charges();
    const s = suggestPayback(l, "zelle", NEW_YORK, "sam");
    expect(s?.person).toBe("sam");
    const fill = fillShares(s?.shares ?? [], (x) => "rowId" in x.share && x.share.rowId === "lilia", s?.budget ?? 0);
    expect(fill.picks).toEqual([{ share: { rowId: "lilia", person: "sam" }, amount: 3200 }]);
    expect(fill.leftOver).toBe(4600);
  });

  test("M2 a fill never links more than the payment or a share holds, and the ledger takes it (random)", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 50000 }), fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }), (amount, ticks) => {
        const l = charges();
        const paid = { ...l, rows: l.rows.map((r) => (r.id === "pay" ? { ...r, amount } : r)) };
        const s = suggestPayback(paid, "pay", NEW_YORK);
        if (!s) return expect.fail("no suggestion");
        const fill = fillShares(s.shares, (x) => ticks[s.shares.indexOf(x)] ?? false, s.budget);
        expect(sum(fill.picks.map((p) => p.amount)) + fill.leftOver).toBe(amount);
        for (const p of fill.picks) expect(p.amount).toBeLessThanOrEqual(s.shares.find((x) => x.share === p.share)?.open ?? 0);
        if (fill.picks.length) must(linkToShares(paid, "pay", fill.picks));
      }),
    );
  });
});

describe("S10 S12 S14 who sent a payment: a name they go by, else their exact name; nothing fuzzy", () => {
  const venmo = (party: string, name = party) => row({ id: `in-${party}`, amount: 3000, name, party });
  const deposit = row({ id: "deposit", amount: 5000, name: "Mobile deposit" });
  const base = ledgerOf([venmo("Sam P"), venmo("Sam Park"), deposit]);
  const at = (l: Ledger, id: string): Row => {
    const r = l.rows.find((x) => x.id === id);
    if (!r) throw new Error(`no row ${id}`);
    return r;
  };

  test("S10 a remembered name matches, case and spaces aside; an unknown one matches no one", () => {
    const l: Ledger = { ...base, rows: [...base.rows, venmo("SAM  P", "SAM  P")], senderNames: [{ name: "Sam P", person: "sam" }] };
    expect(senderMatch(l, at(l, "in-Sam P"))).toEqual({ person: "sam", how: "remembered" });
    expect(senderMatch(l, at(l, "in-SAM  P"))).toEqual({ person: "sam", how: "remembered" });
    expect(senderMatch(base, at(base, "in-Sam P"))).toBeNull();
    expect(senderMatch(l, at(l, "in-Sam Park"))).toEqual({ person: "sam", how: "name" });
  });

  test("S12 a remembered name wins over someone's exact name: it's what you said", () => {
    const l: Ledger = { ...base, senderNames: [{ name: "Sam Park", person: "alex" }] };
    expect(senderMatch(l, at(l, "in-Sam Park"))).toEqual({ person: "alex", how: "remembered" });
  });

  test("S14 only the name a row reads as a person: a bank's own words never match a remembered name", () => {
    const l: Ledger = { ...base, senderNames: [{ name: "Mobile deposit", person: "sam" }] };
    expect(senderMatch(l, at(l, "deposit"))).toBeNull();
  });

  test("S13 a name remembered for someone who's gone matches no one; money out never has a sender", () => {
    const l: Ledger = { ...base, senderNames: [{ name: "Sam P", person: "gone" }] };
    expect(senderMatch(l, at(l, "in-Sam P"))).toBeNull();
    const out = ledgerOf([row({ id: "out", amount: -3000, name: "Sam P", party: "Sam P" })]);
    expect(senderMatch({ ...out, senderNames: [{ name: "Sam P", person: "sam" }] }, at(out, "out"))).toBeNull();
  });
});
