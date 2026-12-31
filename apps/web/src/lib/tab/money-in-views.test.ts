import { describe, expect, test } from "vitest";

import { back, firstView, go, knownSender, mainAnswer, namable, onScreen, type MoneyInView, type MoneyInViews, type ViewAnswer } from "./money-in-views";

/**
 * R11 the money-in card's views, every way through: where each step lands, and that
 * Enter takes the answer of the view on screen, never another's. (Each view's answer
 * is the card's own state, kept because every view stays mounted: the e2e table in
 * review.spec.ts proves those survive.)
 */

/** A distinct answer per view, so it's plain which one Enter took. */
const answers: Record<MoneyInView, ViewAnswer> = {
  shares: { change: { kind: "link", paymentRowId: "p", picks: [{ share: { rowId: "tacos", person: "alex" }, amount: 4000 }] } },
  paidFor: { change: { kind: "paidBackFor", paymentRowId: "p", from: { person: "alex" }, picks: [{ rowId: "wf", amount: 2000 }] } },
  refund: { problem: "Tap the charge it refunds." },
};

type Step = ["go", MoneyInView] | ["back"];

/** Each path from the card's first view: the steps, and the view on screen after each. */
const paths: { owes: boolean; name: string; steps: Step[]; shows: MoneyInView[] }[] = [
  // He owes you: the card opens on his open shares.
  { owes: true, name: "shares → paid back for → refund → back → shares", steps: [["go", "paidFor"], ["go", "refund"], ["back"], ["go", "shares"]], shows: ["paidFor", "refund", "paidFor", "shares"] },
  { owes: true, name: "shares → refund → back", steps: [["go", "refund"], ["back"]], shows: ["refund", "shares"] },
  { owes: true, name: "shares → paid back for → shares → refund → back", steps: [["go", "paidFor"], ["go", "shares"], ["go", "refund"], ["back"]], shows: ["paidFor", "shares", "refund", "shares"] },
  { owes: true, name: "refund twice in a row is one refund; back once", steps: [["go", "refund"], ["go", "refund"], ["back"]], shows: ["refund", "refund", "shares"] },
  { owes: true, name: "back on the first view stays", steps: [["back"]], shows: ["shares"] },
  // He owes you nothing: the card opens on what it paid back for, and there are no shares to open.
  { owes: false, name: "paid back for → refund → back", steps: [["go", "refund"], ["back"]], shows: ["refund", "paidFor"] },
  { owes: false, name: "shares can't open when he owes nothing", steps: [["go", "shares"], ["go", "refund"], ["back"]], shows: ["paidFor", "refund", "paidFor"] },
];

describe("R11 the money-in card's views", () => {
  test.each(paths)("R11 $name (owes: $owes): lands right, and Enter takes the view on screen's answer", ({ owes, steps, shows }) => {
    let views: MoneyInViews = firstView(owes, undefined);
    steps.forEach((step, i) => {
      views = step[0] === "go" ? go(views, step[1], owes) : back(views, owes);
      const visible = onScreen(views, owes);
      expect(visible, `after step ${i + 1}`).toBe(shows[i]);
      expect(mainAnswer(views, owes, answers), `Enter after step ${i + 1}`).toBe(answers[visible]);
    });
  });

  test("R11 a card opens on its draft's view: a refund on Refund (Back goes home), a paid-back-for on its list, else his shares when he owes you", () => {
    expect(firstView(true, "refund")).toEqual({ shown: "refund", from: null });
    expect(back(firstView(true, "refund"), true).shown).toBe("shares");
    expect(back(firstView(false, "refund"), false).shown).toBe("paidFor");
    expect(firstView(true, "paidBackFor").shown).toBe("paidFor");
    expect(firstView(true, "link").shown).toBe("shares");
    expect(firstView(false, undefined).shown).toBe("paidFor");
  });

  test("R11 once his shares are settled elsewhere, the shares view falls to what it paid back for, and Enter follows", () => {
    const views = firstView(true, undefined);
    expect(onScreen(views, false)).toBe("paidFor");
    expect(mainAnswer(views, false, answers)).toBe(answers.paidFor);
  });
});

describe("R11 a money-in card names only people the server knows", () => {
  const saved = [{ id: "alex", name: "Alex Chen" }];
  const planned = [...saved, { id: "planned-0", name: "Casey Fox" }];
  test("R11 someone only another card's draft adds isn't namable by id: the card answers them by name", () => {
    expect(namable(planned, saved).map((p) => p.id)).toEqual(["alex"]);
  });
  test("R11 a payback suggestion for someone only planned isn't offered; one for someone real is", () => {
    expect(knownSender({ person: "planned-0", shares: [] }, saved)).toBeNull();
    expect(knownSender({ person: "alex", shares: [] }, saved)).toEqual({ person: "alex", shares: [] });
    expect(knownSender({ person: null, shares: [] }, saved)).toEqual({ person: null, shares: [] });
  });
});
