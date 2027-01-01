import { ME, NEW_YORK, splitEven, splitOrder, type Ledger, type Row } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import type { QueueCard } from "./review";
import { backTarget, nextCard, skippedLast } from "./review";
import { sessionFaces } from "./review-session";
import { personCased } from "@/lib/row-name";
import { rowBack, shortAccountLabel } from "./views";

/** To review's card layout (W7–W12): fake people and rows only. */

const card = (rowId: string, state: QueueCard["state"] = "todo"): QueueCard => ({ rowId, state, draft: null });

describe("W9 a skipped card waits after the rest for the sitting", () => {
  test("skipped cards go last, in the order you skipped them, marked; an answered one stays where it is", () => {
    const queue = [card("a"), card("b"), card("c", "drafted"), card("d")];
    const ordered = skippedLast(queue, ["b", "a", "c"]);
    expect(ordered.map((c) => c.rowId)).toEqual(["c", "d", "b", "a"]);
    expect(ordered.map((c) => !!c.skipped)).toEqual([false, false, true, true]);
    // Skip, then the next one waiting is the card after it, never the skipped one again first.
    expect(nextCard(skippedLast(queue, ["a"]), "a")).toBe("b");
    expect(nextCard(ordered, "d")).toBe("b");
  });
});

describe("W9 Back goes to where you came from", () => {
  test("← right after → returns to the card you skipped, wherever it waits now; with no trail, the card before", () => {
    const queue = skippedLast([card("a"), card("b"), card("c"), card("d")], ["b"]);
    // On b, Skip: b goes last and c shows; the trail has b.
    expect(backTarget(["b"], queue, "c")).toEqual({ card: "b", at: 0 });
    // Skip the first card: Back still has somewhere to go.
    expect(backTarget(["a"], skippedLast([card("a"), card("b")], ["a"]), "b")).toEqual({ card: "a", at: 0 });
    // A card that left the queue (saved elsewhere) is passed over.
    expect(backTarget(["gone", "a"], queue, "c")).toEqual({ card: "a", at: 1 });
    expect(backTarget([], queue, "c")).toEqual({ card: "a", at: 0 });
    expect(backTarget([], queue, "a")).toBeNull();
  });
});

describe("W10 the faces keep one order for the sitting", () => {
  const row = (id: string, day: string): Row => ({ id, accountId: "sapphire", amount: -3000, currency: "USD", name: id, postedDate: day, pending: false, bankCategoryId: null });
  const base: Ledger = {
    rows: [row("t1", "2026-12-02"), row("t2", "2026-12-05"), row("t3", "2026-12-09")],
    labels: {},
    people: [
      { id: "alex", name: "Alex Chen" },
      { id: "sam", name: "Sam Park" },
      { id: "jordan", name: "Jordan Lee" },
    ],
    settlements: [],
    startingBalances: [],
  } as unknown as Ledger;
  const split = (l: Ledger, id: string, who: string[]) => {
    const r = splitEven(l, id, [ME, ...who]);
    if (!r.ok) throw new Error("split");
    return r.value.ledger;
  };

  test("most split with first, whole history, the same whatever the card", () => {
    const l = split(split(split(base, "t1", ["sam"]), "t2", ["sam", "jordan"]), "t3", ["jordan"]);
    // Sam twice and Jordan twice: Jordan's latest is later, so Jordan first; Alex never, last.
    expect(splitOrder(l, NEW_YORK)).toEqual(["jordan", "sam", "alex"]);
  });

  test("frozen when the sitting starts: a Save that changes who you split with most moves no one; someone new goes last", () => {
    expect(sessionFaces(null, ["sam", "alex"])).toEqual(["sam", "alex"]);
    expect(sessionFaces(["sam", "alex"], ["alex", "sam", "riley"])).toEqual(["sam", "alex", "riley"]);
    // Someone removed drops out.
    expect(sessionFaces(["sam", "alex"], ["alex"])).toEqual(["alex"]);
  });
});

describe("W8 W12 the card's head and list read at a glance", () => {
  test("the account is its bank and last four; Venmo is Venmo; Tab's name when it doesn't know the bank", () => {
    const view = (account: object) => ({ account, row: { added: undefined } }) as unknown as Parameters<typeof shortAccountLabel>[0];
    expect(shortAccountLabel(view({ id: "x", name: "Customized Cash Rewards Visa Signature", mask: "7721", kind: "credit", bank: "Bank of America" }))).toBe("Bank of America ··7721");
    expect(shortAccountLabel(view({ id: "v", name: "Venmo", mask: null, kind: "venmo", bank: "Venmo" }))).toBe("Venmo");
    expect(shortAccountLabel(view({ id: "c", name: "Total Checking", mask: "0193", kind: "checking" }))).toBe("Total Checking ··0193");
  });

  test("a person's name the bank shouts reads as written (the rule, letter by letter); one with any lowercase keeps its capitals", () => {
    expect(personCased("MORGAN DIAZ")).toBe("Morgan Diaz");
    expect(personCased("VENMO PAYMENT")).toBe("Venmo Payment");
    expect(personCased("O'BRIEN-SMITH CAFE")).toBe("O'Brien-Smith Cafe");
    expect(personCased("BofA Customized Cash")).toBe("BofA Customized Cash");
    expect(personCased("IKEA Brooklyn")).toBe("IKEA Brooklyn");
    expect(personCased("A")).toBe("A");
    // A possessive or a dropped letter isn't a new word; a card reader's "*" or "#" starts one.
    expect(personCased("TRADER JOE'S #552")).toBe("Trader Joe's #552");
    expect(personCased("DUNKIN' DONUTS")).toBe("Dunkin' Donuts");
    expect(personCased("SQ *BLUE BOTTLE")).toBe("Sq *Blue Bottle");
    expect(personCased("TST* JOE'S PIZZA")).toBe("Tst* Joe's Pizza");
    // A contraction isn't a new word either; a one-letter start is (D'Angelo).
    expect(personCased("WE'RE OPEN DELI")).toBe("We're Open Deli");
    expect(personCased("Y'ALL EAT")).toBe("Y'all Eat");
    expect(personCased("I'LL BE BACK")).toBe("I'll Be Back");
    expect(personCased("I'VE GOT")).toBe("I've Got");
    expect(personCased("L'OCCITANE")).toBe("L'Occitane");
    expect(personCased("O'BRIEN'S PUB")).toBe("O'Brien's Pub");
    expect(personCased("D'ANGELO BAKERY")).toBe("D'Angelo Bakery");
    expect(personCased("J'S DELI")).toBe("J's Deli");
    expect(personCased("I'M HUNGRY")).toBe("I'm Hungry");
  });
});

describe("W11 More options goes back to To review", () => {
  test("opened from a card, back is that card, labeled To review; else Activity with its filters; never another address", () => {
    expect(rowBack(new URLSearchParams({ back: "/review?row=abc-123" }).toString())).toEqual({ href: "/review?row=abc-123", label: "To review" });
    expect(rowBack("q=tacos")).toEqual({ href: "/activity?q=tacos", label: "Activity" });
    expect(rowBack(new URLSearchParams({ back: "https://example.com", q: "x" }).toString())).toEqual({ href: "/activity?q=x", label: "Activity" });
    expect(rowBack(new URLSearchParams({ back: "/accounts" }).toString())).toEqual({ href: "/activity", label: "Activity" });
  });
});
