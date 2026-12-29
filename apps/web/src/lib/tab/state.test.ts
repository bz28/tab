import { describe, expect, test } from "vitest";

import { check, effectiveLabels, findRow, NEW_YORK, totals } from "@tab/ledger";
import { sampleState } from "./sample";
import { applyChange, canUndo, historyOf, isUndone, receiveRows, typesFor, undo, type Change, type TabState } from "./state";
import { filterRows, noFilters, rowView, toReviewCount } from "./views";

let n = 0;
const meta = () => ({ who: "user" as const, at: "2026-12-28T22:00:00-05:00", id: `t${++n}` });

function apply(state: TabState, change: Change): TabState {
  const outcome = applyChange(state, change, meta());
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.state;
}

const december = (state: TabState) => totals(state.ledger, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK });
const view = (state: TabState, id: string) => rowView(state, findRow(state.ledger, id) as never);
const categoryOf = (state: TabState, id: string) => effectiveLabels(state.ledger, findRow(state.ledger, id)!).categoryId;
const listed = (state: TabState, filters = noFilters) => filterRows(state, filters).map((v) => v.row.id);

describe("G1 change a row's type to Transfer", () => {
  test("the row becomes a Transfer and leaves To review; the bank row is untouched", () => {
    const before = sampleState();
    const raw = structuredClone(findRow(before.ledger, "whole-foods"));
    const after = apply(before, { kind: "setType", rowId: "whole-foods", type: "Transfer" });
    expect(view(after, "whole-foods").labels.type).toBe("Transfer");
    expect(view(after, "whole-foods").toReview).toBe(false);
    expect(listed(after, { ...noFilters, view: "transfers" })).toContain("whole-foods");
    expect(findRow(after.ledger, "whole-foods")).toEqual(raw);
  });

  test("it leaves every total", () => {
    const before = sampleState();
    const after = apply(before, { kind: "setType", rowId: "whole-foods", type: "Transfer" });
    expect(december(after).yourSpend).toBe(december(before).yourSpend - 8640);
    expect(december(after).totalPaid).toBe(december(before).totalPaid - 8640);
    expect(december(after).yourSpendByCategory.groceries ?? 0).toBe((december(before).yourSpendByCategory.groceries ?? 0) - 8640);
  });
});

describe("G3 rename a category", () => {
  test("every row shows the new name", () => {
    const after = apply(sampleState(), { kind: "renameCategory", id: "restaurants", name: "Eating out" });
    const rows = filterRows(after, noFilters).filter((v) => v.labels.categoryId === "restaurants");
    expect(rows.length).toBeGreaterThan(2);
    for (const v of rows) expect(v.category?.name).toBe("Eating out");
  });

  test("a name you already have is refused", () => {
    const outcome = applyChange(sampleState(), { kind: "renameCategory", id: "restaurants", name: "groceries" }, meta());
    expect(outcome).toEqual({ ok: false, error: "You already have groceries" });
  });
});

describe("G4 merge Entertainment into Concerts", () => {
  test("rows move, future rows follow, and history notes the merge on each row", () => {
    const state = apply(sampleState(), { kind: "setCategory", rowId: "tickets", categoryId: "entertainment" });
    const after = apply(state, { kind: "mergeCategory", from: "entertainment", into: "concerts" });
    expect(categoryOf(after, "tickets")).toBe("concerts");
    expect(after.bankMap.Entertainment).toBe("concerts");
    expect(after.categories.find((c) => c.id === "entertainment")?.mergedInto).toBe("concerts");
    expect(historyOf(after, "tickets")[0]).toMatchObject({ what: "Merged", before: "Entertainment", after: "Concerts" });
  });
});

describe("G5 archive a category", () => {
  test("it stays on old rows", () => {
    const after = apply(sampleState(), { kind: "archiveCategory", id: "concerts", archived: true });
    expect(view(after, "tickets").category).toMatchObject({ name: "Concerts", archived: true });
  });
});

describe("G6 map the bank's Entertainment to your Concerts", () => {
  test("future rows arrive as Concerts; rows already here keep theirs", () => {
    let state = apply(sampleState(), { kind: "mapBankCategory", name: "Entertainment", categoryId: "concerts" });
    state = receiveRows(
      state,
      [{ id: "new-show", accountId: "sapphire", amount: -4500, currency: "USD", name: "Bowery Ballroom", postedDate: "2026-12-28", pending: false, bankCategory: "Entertainment" }],
      { ...meta(), who: "sync" },
    );
    expect(categoryOf(state, "new-show")).toBe("concerts");
  });
});

describe("G7 new rows sync in", () => {
  test("all in To review, labeled just me with the bank's category; syncing twice changes nothing", () => {
    const incoming = [
      { id: "new-1", accountId: "sapphire", amount: -1200, currency: "USD" as const, name: "Joe's Pizza", postedDate: "2026-12-28", pending: false, bankCategory: "Restaurants" },
      { id: "new-2", accountId: "venmo", amount: -900, currency: "USD" as const, name: "Sam", postedDate: "2026-12-28", pending: false, bankCategory: null },
    ];
    const once = receiveRows(sampleState(), incoming, { ...meta(), who: "sync" });
    const twice = receiveRows(once, incoming, { ...meta(), who: "sync" });
    expect(twice).toBe(once);
    for (const id of ["new-1", "new-2"]) {
      const v = view(once, id);
      expect(v.toReview).toBe(true);
      expect(v.labels.shares).toEqual([{ person: "me", amount: v.row.amount }]);
    }
    expect(view(once, "new-1").category?.name).toBe("Restaurants");
    expect(historyOf(once, "new-1")[0]).toMatchObject({ who: "sync", what: "Arrived" });
  });
});

describe("G8 ✓ Looks right", () => {
  test("leaves To review; its labels stay exactly as they were", () => {
    const before = sampleState();
    const after = apply(before, { kind: "review", rowId: "whole-foods" });
    expect(view(after, "whole-foods").toReview).toBe(false);
    expect(toReviewCount(after)).toBe(toReviewCount(before) - 1);
    expect(after.ledger).toEqual(before.ledger);
    expect(december(after)).toEqual(december(before));
  });
});

describe("G9 paired transfers", () => {
  test("skip To review and stay out of the main list, but show under Transfers", () => {
    const state = sampleState();
    expect(view(state, "chase-venmo-sushi").toReview).toBe(false);
    expect(listed(state)).not.toContain("chase-venmo-sushi");
    expect(listed(state, { ...noFilters, view: "transfers" })).toContain("chase-venmo-sushi");
  });
});

describe("G10 rows before the day you connected", () => {
  test("not in To review, shown as the bank labeled them, still editable", () => {
    const state = sampleState();
    const v = view(state, "nov-dinner");
    expect(v.toReview).toBe(false);
    expect(v.asBankLabeled).toBe(true);
    expect(listed(state, { ...noFilters, view: "review" })).not.toContain("nov-dinner");
    const edited = apply(state, { kind: "setCategory", rowId: "nov-dinner", categoryId: "travel" });
    expect(view(edited, "nov-dinner").category?.name).toBe("Travel");
  });
});

describe("G11 edit a pre-Tab row", () => {
  test("counts as reviewed: no longer shown as the bank labeled it", () => {
    const after = apply(sampleState(), { kind: "setType", rowId: "nov-dinner", type: "Transfer" });
    expect(view(after, "nov-dinner").asBankLabeled).toBe(false);
    expect(view(after, "nov-dinner").toReview).toBe(false);
  });
});

describe("G13 any change", () => {
  const changes: Change[] = [
    { kind: "setType", rowId: "whole-foods", type: "Transfer" },
    { kind: "setType", rowId: "venmo-jordan-gift", type: "Income" },
    { kind: "setCategory", rowId: "whole-foods", categoryId: "bars" },
    { kind: "setNote", rowId: "whole-foods", note: "  for the party " },
    { kind: "review", rowId: "deposit" },
    { kind: "pickTie", rowId: "chase-venmo-32", pick: "venmo-alex-32" },
    { kind: "createCategory", id: "c-new", name: "Pets", parentId: null, color: "teal" },
    { kind: "renameCategory", id: "bars", name: "Pubs" },
    { kind: "setParent", id: "fees", parentId: "fun" },
    { kind: "setColor", id: "fees", color: "red" },
    { kind: "archiveCategory", id: "travel", archived: true },
    { kind: "mergeCategory", from: "entertainment", into: "concerts" },
    { kind: "mapBankCategory", name: "Transfer", categoryId: "fees" },
  ];
  for (const change of changes) {
    test(`${change.kind}: history shows who, when, before and after; undo restores it exactly`, () => {
      const before = sampleState();
      const outcome = applyChange(before, change, meta());
      if (!outcome.ok) throw new Error(outcome.error);
      const entry = outcome.entry!;
      expect(entry).toMatchObject({ who: "user", at: "2026-12-28T22:00:00-05:00" });
      expect(entry.before).not.toBe("");
      expect(entry.after).not.toBe("");
      expect(entry.patches.length).toBeGreaterThan(0);
      // The money math's own rules still hold after the change.
      expect(check(outcome.state.ledger)).toEqual([]);
      expect(canUndo(outcome.state, entry.id)).toBe(true);
      const undone = undo(outcome.state, entry.id, meta());
      if (!undone.ok) throw new Error(undone.error);
      const { history: _a, ...rest } = undone.state;
      const { history: _b, ...original } = before;
      expect(rest).toEqual(original);
      expect(undone.state.history.at(-1)).toMatchObject({ undoes: entry.id });
      expect(canUndo(undone.state, entry.id)).toBe(false);
    });
  }

  test("a change that changes nothing leaves no history", () => {
    const state = sampleState();
    const outcome = applyChange(state, { kind: "setCategory", rowId: "tickets", categoryId: "concerts" }, meta());
    expect(outcome).toMatchObject({ ok: true, entry: null });
    if (outcome.ok) expect(outcome.state).toBe(state);
  });

  test("an older change can't be undone over a newer one", () => {
    const a = apply(sampleState(), { kind: "setCategory", rowId: "whole-foods", categoryId: "bars" });
    const first = a.history.at(-1)!.id;
    const b = apply(a, { kind: "setCategory", rowId: "whole-foods", categoryId: "travel" });
    expect(canUndo(b, first)).toBe(false);
    expect(undo(b, first, meta()).ok).toBe(false);
  });

  test("a category in use can't be un-created", () => {
    const a = apply(sampleState(), { kind: "createCategory", id: "c-pets", name: "Pets", parentId: null, color: "teal" });
    const created = a.history.at(-1)!.id;
    const b = apply(a, { kind: "setCategory", rowId: "whole-foods", categoryId: "c-pets" });
    expect(undo(b, created, meta())).toMatchObject({ ok: false });
  });
});

describe("J6 transfer ties", () => {
  test("picking pairs the bank row with the one you chose; the other counts on its own", () => {
    const state = sampleState();
    expect(view(state, "chase-venmo-32").tie).toEqual(["venmo-jordan-32", "venmo-alex-32"]);
    expect(applyChange(state, { kind: "review", rowId: "chase-venmo-32" }, meta())).toMatchObject({ ok: false });
    const after = apply(state, { kind: "pickTie", rowId: "chase-venmo-32", pick: "venmo-alex-32" });
    const bank = view(after, "chase-venmo-32");
    expect(bank).toMatchObject({ hidden: true, pairedWith: "venmo-alex-32", tie: undefined });
    expect(bank.labels.type).toBe("Transfer");
    expect(view(after, "venmo-alex-32").pairedWith).toBe("chase-venmo-32");
    expect(view(after, "venmo-jordan-32").pairedWith).toBeUndefined();
    expect(listed(after)).not.toContain("chase-venmo-32");
  });

  test("a pick that isn't one of the matches is refused", () => {
    expect(applyChange(sampleState(), { kind: "pickTie", rowId: "chase-venmo-32", pick: "whole-foods" }, meta())).toMatchObject({
      ok: false,
    });
  });
});

describe("categories nest one level deep", () => {
  test("a category with children can't go under another", () => {
    expect(applyChange(sampleState(), { kind: "setParent", id: "food", parentId: "fun" }, meta())).toMatchObject({ ok: false });
  });
  test("merging a parent moves its children under what it merged into", () => {
    const after = apply(sampleState(), { kind: "mergeCategory", from: "fun", into: "food" });
    expect(after.categories.find((c) => c.id === "concerts")?.parentId).toBe("food");
  });
});

describe("filters live in the address bar", () => {
  test("they read back the same, and junk is ignored", async () => {
    const { filtersFrom, filtersToQuery } = await import("./views");
    const filters = { ...noFilters, view: "review" as const, q: "tacos", type: "Spending" as const, from: "2026-12-01" };
    expect(filtersFrom(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
    expect(filtersFrom(new URLSearchParams("view=nope&type=Bogus&from=yesterday"))).toEqual(noFilters);
  });
});

describe("a change can't break the money math", () => {
  test("a payment whose money is linked to shares can't stop being a Payback", () => {
    const outcome = applyChange(sampleState(), { kind: "setType", rowId: "venmo-alex-tickets", type: "Income" }, meta());
    expect(outcome).toEqual({ ok: false, error: "Money is linked to this row. Unlink it first, then change it" });
  });
  test("a purchase someone paid back can't stop being Spending", () => {
    const outcome = applyChange(sampleState(), { kind: "setType", rowId: "tickets", type: "Transfer" }, meta());
    expect(outcome).toMatchObject({ ok: false });
  });
  test("an unlinked payment can change freely", () => {
    expect(applyChange(sampleState(), { kind: "setType", rowId: "venmo-jordan-gift", type: "Income" }, meta()).ok).toBe(true);
  });
});

describe("a type has to fit the row's direction", () => {
  test("money out can't be a Payback or Income, so it never drops out of your spend", () => {
    const before = sampleState();
    for (const type of ["Payback", "Income", "Refund"] as const) {
      expect(applyChange(before, { kind: "setType", rowId: "whole-foods", type }, meta())).toMatchObject({ ok: false });
    }
    expect(typesFor(findRow(before.ledger, "whole-foods")!)).toEqual(["Spending", "Transfer"]);
  });
  test("money in can't be Spending", () => {
    expect(applyChange(sampleState(), { kind: "setType", rowId: "venmo-jordan-gift", type: "Spending" }, meta())).toMatchObject({ ok: false });
  });
});

describe("archiving a parent", () => {
  test("waits until nothing live sits under it, so no category goes missing from the lists", () => {
    expect(applyChange(sampleState(), { kind: "archiveCategory", id: "food", archived: true }, meta())).toEqual({
      ok: false,
      error: "Move or archive the categories under Food & drink first",
    });
  });
});

describe("G9 an open tie", () => {
  test("stays in To review after other edits, until you pick", () => {
    const before = sampleState();
    const after = apply(before, { kind: "setCategory", rowId: "chase-venmo-32", categoryId: "fees" });
    expect(view(after, "chase-venmo-32").toReview).toBe(true);
    expect(toReviewCount(after)).toBe(toReviewCount(before));
    const picked = apply(after, { kind: "pickTie", rowId: "chase-venmo-32", pick: "venmo-alex-32" });
    expect(view(picked, "chase-venmo-32").toReview).toBe(false);
  });
});

describe("a live category never sits under an archived one", () => {
  test("bringing back, or undoing the archive of, a child under an archived parent is refused", () => {
    let state = sampleState();
    for (const id of ["bars", "restaurants", "groceries", "food"]) state = apply(state, { kind: "archiveCategory", id, archived: true });
    const groceriesArchived = state.history.find((e) => e.what === "Archived" && e.before === "Groceries")!.id;
    expect(applyChange(state, { kind: "archiveCategory", id: "groceries", archived: false }, meta())).toEqual({
      ok: false,
      error: "Food & drink is archived. Bring it back first",
    });
    expect(undo(state, groceriesArchived, meta())).toMatchObject({ ok: false });
    // Bring the parent back first, and then the child can come back.
    state = apply(state, { kind: "archiveCategory", id: "food", archived: false });
    const broughtBack = state.history.at(-1)!.id;
    state = apply(state, { kind: "archiveCategory", id: "groceries", archived: false });
    // Undoing the parent's return would archive it over a live child: the message says so.
    expect(undo(state, broughtBack, meta())).toEqual({ ok: false, error: "Move or archive the categories under Food & drink first" });
  });
});

describe("G13 undone", () => {
  test("stays undone through later edits to the row, and stops being undone when the undo is undone", () => {
    let state = apply(sampleState(), { kind: "setType", rowId: "whole-foods", type: "Transfer" });
    const change = state.history.at(-1)!.id;
    const outcome = undo(state, change, meta());
    if (!outcome.ok) throw new Error(outcome.error);
    state = outcome.state;
    const theUndo = state.history.at(-1)!.id;
    expect(isUndone(state, change)).toBe(true);
    const edited = apply(state, { kind: "setCategory", rowId: "whole-foods", categoryId: "bars" });
    expect(isUndone(edited, change)).toBe(true);
    const redo = undo(state, theUndo, meta());
    if (!redo.ok) throw new Error(redo.error);
    expect(isUndone(redo.state, change)).toBe(false);
    expect(isUndone(redo.state, theUndo)).toBe(true);
  });
});
