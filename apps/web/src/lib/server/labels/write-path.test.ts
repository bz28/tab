import { schema } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { applyUnit, undoEntry } from "@/lib/labels/apply";

import { december, type December } from "./test-helpers";

/**
 * The write path against a real Postgres, on the made-up December: every
 * change goes through `change`, is checked by the money math, and is read
 * back from the database. Named by case ID (docs/test_cases.md).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("the write path", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const ticketsCustom = (me: number, alex: number, sam: number) =>
    d.ok({ kind: "splitCustom", rowId: d.row("tickets"), shares: [{ person: ME, amount: -me }, { person: d.person("alex"), amount: -alex }, { person: d.person("sam"), amount: -sam }] });

  describe("C. linking money in", () => {
    test("C1 tickets: you $60, Alex $70, Sam $70; Alex pays Dec 4, Sam pays Jan 2", async () => {
      await fresh();
      await ticketsCustom(6000, 7000, 7000);
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-tickets"), picks: [{ share: d.share("tickets", "alex") }] });
      const before = await d.view();
      expect(before.owedToYou.byPerson[d.person("sam")]).toBe(7000);
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-sam-jan2"), picks: [{ share: d.share("tickets", "sam") }] });
      const dec = await d.december();
      // Only the tickets in Concerts-like Entertainment move: your $60 is December's; paybacks change no spend.
      expect(dec.totals.yourSpendByCategory[d.category("entertainment")]).toBe(6000);
      const jan = await d.view({ from: "2027-01-01", to: "2027-01-31" });
      expect(jan.totals.yourSpend).toBe(0);
      expect(jan.owedToYou.byPerson[d.person("sam")]).toBe(0);
    });

    test("C2 +$110 linked as Alex $50 + Sam $60: both settled", async () => {
      await fresh();
      await ticketsCustom(9000, 5000, 6000);
      await d.ok({ kind: "link", paymentRowId: d.row("zelle-alex-110"), picks: [{ share: d.share("tickets", "alex") }, { share: d.share("tickets", "sam") }] });
      expect(await d.open(d.share("tickets", "alex"))).toBe(0);
      expect(await d.open(d.share("tickets", "sam"))).toBe(0);
    });

    test("C3 one payment covers several purchases", async () => {
      await fresh();
      await ticketsCustom(9000, 5000, 6000);
      await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
      await d.ok({
        kind: "link",
        paymentRowId: d.row("venmo-alex-150"),
        picks: [{ share: d.share("tickets", "alex") }, { share: d.share("tickets", "sam") }, { share: d.share("dinner-tacos", "alex") }],
      });
      for (const ref of [d.share("tickets", "alex"), d.share("tickets", "sam"), d.share("dinner-tacos", "alex")]) expect(await d.open(ref)).toBe(0);
      expect((await d.view()).rows.find((r) => r.row.id === d.row("venmo-alex-150"))?.left).toBe(0);
    });

    test("C4 Alex pays $40 of $70: owes $30", async () => {
      await fresh();
      await ticketsCustom(6000, 7000, 7000);
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex") }] });
      expect(await d.open(d.share("tickets", "alex"))).toBe(3000);
    });

    test("C5 +$160 in, only $150 owed: $10 left stays on the payment", async () => {
      await fresh();
      await ticketsCustom(5000, 15000, 0);
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-160"), picks: [{ share: d.share("tickets", "alex") }] });
      const view = await d.view();
      expect(view.moneyLeft).toContainEqual({ rowId: d.row("venmo-alex-160"), left: 1000 });
      expect(view.rows.find((r) => r.row.id === d.row("venmo-alex-160"))?.left).toBe(1000);
    });

    test("C6 picking $160 of shares for a +$150 payment is refused: $10 over", async () => {
      await fresh();
      await ticketsCustom(4000, 16000, 0);
      const before = await d.state();
      expect(await d.refused({ kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("tickets", "alex"), amount: 16000 }] })).toBe(
        "$10.00 over: a payment can't cover more than itself",
      );
      expect(await d.state()).toEqual(before);
    });

    test("C7 a payback links fine while the charge is still pending", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("lilia-pending"), people: [ME, d.person("alex")] });
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("lilia-pending", "alex") }] });
      expect(await d.open(d.share("lilia-pending", "alex"))).toBe(0);
    });

    test("C8 Alex's one payment covers his share and Sam's: no extra credit for Alex", async () => {
      await fresh();
      await ticketsCustom(9000, 5000, 6000);
      await d.ok({ kind: "link", paymentRowId: d.row("zelle-alex-110"), picks: [{ share: d.share("tickets", "alex") }, { share: d.share("tickets", "sam") }] });
      const cards = (await d.view()).personCards;
      const alex = cards.find((c) => c.person === d.person("alex"));
      const sam = cards.find((c) => c.person === d.person("sam"));
      // Alex still owes his $40 from before Tab: the $60 he sent for Sam is Sam's, not credit for him.
      expect(alex).toMatchObject({ paidBack: 5000, owesYou: 4000 });
      expect(sam).toMatchObject({ paidBack: 6000, owesYou: 0 });
    });

    test("C9 unlink: balances return exactly", async () => {
      await fresh();
      await ticketsCustom(6000, 7000, 7000);
      const before = (await d.view()).owedToYou;
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex") }] });
      await d.ok({ kind: "unlink", paymentRowId: d.row("venmo-alex-40"), share: d.share("tickets", "alex") });
      expect((await d.view()).owedToYou).toEqual(before);
    });

    test("C10 link +$120 to Alex as a person: oldest open shares first, each piece visible", async () => {
      await fresh();
      await ticketsCustom(6000, 7000, 7000);
      await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
      const entry = await d.ok({ kind: "linkToPerson", paymentRowId: d.row("venmo-alex-120"), person: d.person("alex") });
      // Oldest first: the $40 from before Tab (Nov 30), then $70 of the tickets (Dec 2), then $10 of dinner (Dec 10).
      const links = (await d.state()).ledger.settlements.filter((s) => s.kind === "link");
      expect(links.map((l) => l.amount)).toEqual([4000, 7000, 1000]);
      expect(entry.after).toContain("$70.00");
      expect(await d.open(d.share("dinner-tacos", "alex"))).toBe(3000);
    });

    test("C11 a Chase deposit links the same as a Venmo", async () => {
      await fresh();
      await ticketsCustom(6000, 7000, 7000);
      await d.ok({ kind: "link", paymentRowId: d.row("deposit"), picks: [{ share: d.share("tickets", "sam") }] });
      expect(await d.open(d.share("tickets", "sam"))).toBe(0);
    });

    test("C12 Sam's share paid in cash: settled, no row, history says cash", async () => {
      await fresh();
      await ticketsCustom(6000, 7000, 7000);
      const rowsBefore = (await d.state()).ledger.rows.length;
      const entry = await d.ok({ kind: "paidInCash", share: d.share("tickets", "sam") });
      expect(entry.what).toBe("Paid in cash");
      expect(entry.who).toBe("user");
      expect(await d.open(d.share("tickets", "sam"))).toBe(0);
      expect((await d.state()).ledger.rows.length).toBe(rowsBefore);
    });

    test("C13 on me for Alex's $20: Alex settled, your spend +$20 in that category", async () => {
      await fresh();
      await d.ok({ kind: "splitCustom", rowId: d.row("dinner-tacos"), shares: [{ person: ME, amount: -6000 }, { person: d.person("alex"), amount: -2000 }] });
      const before = (await d.december()).totals;
      await d.ok({ kind: "onMe", share: d.share("dinner-tacos", "alex") });
      const after = (await d.december()).totals;
      expect(await d.open(d.share("dinner-tacos", "alex"))).toBe(0);
      expect(after.yourSpend - before.yourSpend).toBe(2000);
      expect((after.yourSpendByCategory[d.category("restaurants")] ?? 0) - (before.yourSpendByCategory[d.category("restaurants")] ?? 0)).toBe(2000);
      expect(after.totalPaid).toBe(before.totalPaid);
    });

    test("C14 a Venmo that's not a payback becomes Income and never touches balances", async () => {
      await fresh();
      const before = await d.december();
      await d.ok({ kind: "notPayback", paymentRowId: d.row("venmo-jordan-gift") });
      const after = await d.december();
      expect(after.rows.find((r) => r.row.id === d.row("venmo-jordan-gift"))?.labels.type).toBe("Income");
      expect(after.totals.income - before.totals.income).toBe(2500);
      expect(after.owedToYou).toEqual(before.owedToYou);
    });

    test("C18 money in made Income with no category of its own goes where your bank's income goes, by either way (its type, Not a payback)", async () => {
      await fresh();
      const income = d.category("income");
      for (const [rowId, change] of [
        [d.row("venmo-jordan-gift"), { kind: "notPayback" as const, paymentRowId: d.row("venmo-jordan-gift") }],
        [d.row("venmo-alex-100"), { kind: "setType" as const, rowId: d.row("venmo-alex-100"), type: "Income" as const }],
      ] as const) {
        // No category of its own (as a bank's "Transfer in" comes): Income files it under Income, never No category.
        await d.ok({ kind: "setCategory", rowId, categoryId: null });
        const entry = await d.ok(change);
        // Said in the change's history, as everything a change does is.
        expect(entry.after).toMatch(/^Income, filed under Income/);
        const labels = (await d.view()).rows.find((r) => r.row.id === rowId)?.labels;
        expect(labels?.type).toBe("Income");
        expect(labels?.categoryId).toBe(income);
      }
      // A category it already has stays.
      await d.ok({ kind: "setType", rowId: d.row("venmo-alex-100"), type: "Payback" });
      await d.ok({ kind: "setCategory", rowId: d.row("venmo-alex-100"), categoryId: d.category("gifts") });
      await d.ok({ kind: "setType", rowId: d.row("venmo-alex-100"), type: "Income" });
      expect((await d.view()).rows.find((r) => r.row.id === d.row("venmo-alex-100"))?.labels.categoryId).toBe(d.category("gifts"));
    });

    test("C15 Alex sends $100 for his and Sam's shares: filled in tick order, either editable", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
      const pay = d.row("venmo-alex-100");
      await d.ok({ kind: "link", paymentRowId: pay, picks: [{ share: d.share("tickets", "alex") }, { share: d.share("tickets", "sam") }] });
      const links = (await d.state()).ledger.settlements.filter((s) => s.kind === "link").map((l) => l.amount);
      expect(links).toEqual([6667, 3333]);
      expect(await d.open(d.share("tickets", "sam"))).toBe(3333);
      // Edit Sam's piece: unlink it and link $20 instead.
      await d.ok({ kind: "unlink", paymentRowId: pay, share: d.share("tickets", "sam") });
      await d.ok({ kind: "link", paymentRowId: pay, picks: [{ share: d.share("tickets", "sam"), amount: 2000 }] });
      expect(await d.open(d.share("tickets", "sam"))).toBe(4666);
    });

    test("C16 a payment with $10 left: found by the filter; setting the rest to income moves only that $10", async () => {
      await fresh();
      await ticketsCustom(5000, 15000, 0);
      const pay = d.row("venmo-alex-160");
      await d.ok({ kind: "link", paymentRowId: pay, picks: [{ share: d.share("tickets", "alex") }] });
      const before = await d.december();
      expect(before.moneyLeft.map((m) => m.rowId)).toContain(pay);
      await d.ok({ kind: "setRestIsIncome", paymentRowId: pay, restIsIncome: true });
      const after = await d.december();
      expect(after.totals.income - before.totals.income).toBe(1000);
      expect(after.moneyLeft.map((m) => m.rowId)).not.toContain(pay);
      expect(after.owedToYou).toEqual(before.owedToYou);
    });
  });

  test("B3 remove Jordan after his payback was linked: the payment comes loose and is flagged; no total changes on its own", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam"), d.person("jordan")] });
    const gift = d.row("venmo-jordan-gift");
    await d.ok({ kind: "link", paymentRowId: gift, picks: [{ share: d.share("tickets", "jordan") }] });
    const before = await d.december();
    const result = await d.change({ kind: "removePerson", rowId: d.row("tickets"), person: d.person("jordan") });
    expect(result.ok && result.loose).toEqual([{ kind: "link", share: d.share("tickets", "jordan"), amount: 2500 }]);
    const after = await d.december();
    const giftView = after.rows.find((r) => r.row.id === gift);
    expect(giftView?.loose).toEqual([{ kind: "link", share: d.share("tickets", "jordan"), amount: 2500 }]);
    expect(giftView?.left).toBe(2500);
    expect(after.totals.totalPaid).toBe(before.totals.totalPaid);
    expect(after.totals.income).toBe(before.totals.income);
    // Relinking it clears the flag.
    await d.ok({ kind: "link", paymentRowId: gift, picks: [{ share: d.share("tickets", "alex") }] });
    expect((await d.view()).rows.find((r) => r.row.id === gift)?.loose).toEqual([]);
  });

  describe("G. types, categories, review, history", () => {
    test("G1 a row changed to Transfer leaves every total", async () => {
      await fresh();
      const before = (await d.december()).totals;
      await d.ok({ kind: "setType", rowId: d.row("whole-foods"), type: "Transfer" });
      const after = (await d.december()).totals;
      expect(before.yourSpend - after.yourSpend).toBe(8640);
      expect(before.totalPaid - after.totalPaid).toBe(8640);
      expect(after.paidForOthers).toBe(before.paidForOthers);
    });

    test("G2 +$40 refund on a $100 charge split 50/50: each share drops to $30", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] });
      await d.ok({ kind: "refund", rowId: d.row("carbone-refund"), of: d.row("carbone") });
      const view = await d.december();
      expect(await d.open(d.share("carbone", "sam"))).toBe(3000);
      expect(view.personCards.find((c) => c.person === d.person("sam"))?.paidFor).toBe(3000);
    });

    test("G3 rename a category: every row shows the new name", async () => {
      await fresh();
      await d.ok({ kind: "renameCategory", id: d.category("restaurants"), name: "Eating out" });
      const state = await d.state();
      const names = (await d.view()).rows
        .filter((r) => r.row.bankCategory === "RESTAURANTS")
        .map((r) => state.categories.find((c) => c.id === r.labels.categoryId)?.name);
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names)).toEqual(new Set(["Eating out"]));
    });

    test("G4 merge Entertainment into Concerts: rows move; history notes the merge", async () => {
      await fresh();
      const entry = await d.ok({ kind: "mergeCategory", from: d.category("entertainment"), into: d.category("concerts") });
      expect(entry).toMatchObject({ what: "Merged", before: "Entertainment", after: "Concerts" });
      const view = await d.view();
      expect(view.rows.find((r) => r.row.id === d.row("tickets"))?.labels.categoryId).toBe(d.category("concerts"));
      expect(view.state.categories.find((c) => c.id === d.category("entertainment"))?.mergedInto).toBe(d.category("concerts"));
    });

    test("G23 an undo says what it undid in that change's own words and order: never a merge the other way", async () => {
      await fresh();
      const entry = await d.ok({ kind: "mergeCategory", from: d.category("entertainment"), into: d.category("concerts") });
      const undo = await d.undo(entry.id);
      if (!undo.ok || !undo.entry) throw new Error("undo refused");
      // "Undid: Merged: Entertainment → Concerts", never "Undid: Merged: Concerts → Entertainment" (a merge the other way).
      expect(undo.entry).toMatchObject({ what: "Merged", undid: true, before: "Entertainment", after: "Concerts" });
      // Undoing the undo is the merge again, in the same words.
      const redo = await d.undo(undo.entry.id);
      if (!redo.ok || !redo.entry) throw new Error("redo refused");
      expect(redo.entry).toMatchObject({ what: "Merged", before: "Entertainment", after: "Concerts" });
      expect(redo.entry.undid).toBeUndefined();
      // A change's own words are never read back or cut, whatever you typed in them.
      const words = "lunch · Sam P; undoing it, see Sam";
      const note = await d.ok({ kind: "setNote", rowId: d.row("whole-foods"), note: words });
      const undoNote = await d.undo(note.id);
      if (!undoNote.ok || !undoNote.entry) throw new Error("undo refused");
      const redoNote = await d.undo(undoNote.entry.id);
      if (!redoNote.ok || !redoNote.entry) throw new Error("redo refused");
      expect(undoNote.entry).toMatchObject({ what: "Note", undid: true, after: words });
      expect(redoNote.entry).toMatchObject({ what: "Note", before: note.before, after: words });
      // A card's answer and its category saved together are one entry, "Split · Category": its undo keeps the whole
      // "what", and undoing that is the same "what" again.
      const ctx = { who: "user" as const, at: "2026-12-30T16:00:00.000Z", newId: () => crypto.randomUUID() };
      const saved = applyUnit(await d.state(), [{ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("sam")] }, { kind: "setCategory", rowId: d.row("whole-foods"), categoryId: d.category("bars") }], ctx);
      if (!saved.ok || !saved.entry) throw new Error("unit refused");
      expect(saved.entry.what).toContain(" · ");
      const undoUnit = undoEntry(saved.state, saved.entry);
      if (!undoUnit.ok || !undoUnit.entry) throw new Error("undo refused");
      expect(undoUnit.entry).toMatchObject({ what: saved.entry.what, undid: true, before: saved.entry.before, after: saved.entry.after });
      const redoUnit = undoEntry(undoUnit.state, undoUnit.entry);
      expect(redoUnit.ok && redoUnit.entry?.what).toBe(saved.entry.what);
      // A category's own name is in its changes' words, whatever marks it holds: never cut by an undo.
      const kids = await d.ok({ kind: "createCategory", name: "Kids — School · Fees", parentId: null, color: "blue" });
      const moved = await d.ok({ kind: "setParent", id: kids.entityId, parentId: d.category("fees") });
      const undoMoved = await d.undo(moved.id);
      if (!undoMoved.ok || !undoMoved.entry) throw new Error("undo refused");
      expect(undoMoved.entry).toMatchObject({ what: moved.what, undid: true });
      const redoMoved = await d.undo(undoMoved.entry.id);
      expect(redoMoved.ok && redoMoved.entry).toMatchObject({ what: moved.what });
      expect(redoMoved.ok && redoMoved.entry?.undid).toBeUndefined();
      // Nor a name that starts like an undo's words: undid is a flag, never read out of "what".
      const looks = await d.ok({ kind: "createCategory", name: "Undid: Kids", parentId: null, color: "blue" });
      const movedLooks = await d.ok({ kind: "setParent", id: looks.entityId, parentId: d.category("fees") });
      const undoLooks = await d.undo(movedLooks.id);
      expect(undoLooks.ok && undoLooks.entry).toMatchObject({ what: "Undid: Kids sits under", undid: true });
    });

    test("G5 archive a category: stays on old rows, gone from the picker", async () => {
      await fresh();
      await d.ok({ kind: "archiveCategory", id: d.category("bars"), archived: true });
      expect((await d.view()).rows.find((r) => r.row.id === d.row("nye-bar"))?.labels.categoryId).toBe(d.category("bars"));
      expect(await d.refused({ kind: "setCategory", rowId: d.row("whole-foods"), categoryId: d.category("bars") })).toMatch(/archived/);
    });

    test("G5 a live category never sits under an archived one, either way round (undo included)", async () => {
      await fresh();
      const food = await d.ok({ kind: "createCategory", name: "Food & drink", parentId: null, color: "amber" });
      const foodId = food.patches.find((p) => p.slot.k === "category")?.slot;
      const id = foodId && "id" in foodId ? foodId.id : "";
      await d.ok({ kind: "setParent", id: d.category("bars"), parentId: id });
      // Archiving the parent takes Bars along (P23); Bars can't come back on its own.
      await d.ok({ kind: "archiveCategory", id, archived: true });
      expect(await d.refused({ kind: "archiveCategory", id: d.category("bars"), archived: false })).toMatch(/sits under Food & drink/);
      expect(await d.refused({ kind: "createCategory", name: "Wine bars", parentId: id, color: "amber" })).toMatch(/sits under Food & drink/);
      // Undoing a child's archive while its parent stays archived is refused too.
      await d.ok({ kind: "archiveCategory", id, archived: false });
      const barsArchived = await d.ok({ kind: "archiveCategory", id: d.category("bars"), archived: true });
      await d.ok({ kind: "archiveCategory", id, archived: true });
      const undone = await d.undo(barsArchived.id);
      expect(undone.ok ? "" : undone.error).toMatch(/changed again|sits under Food & drink/);
    });

    test("G6 map the bank's Entertainment to Concerts: future rows arrive as Concerts, old rows keep theirs", async () => {
      await fresh();
      await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
      const id = await d.arrive({ amount: -5500, name: "Bowery Ballroom", bankCategory: "ENTERTAINMENT", date: "2026-12-27" });
      const view = await d.view();
      expect(view.rows.find((r) => r.row.id === id)?.labels.categoryId).toBe(d.category("concerts"));
      expect(view.rows.find((r) => r.row.id === d.row("tickets"))?.labels.categoryId).toBe(d.category("entertainment"));
    });

    test("G7 new rows sync in: in To review, just me, the bank's category", async () => {
      await fresh();
      const id = await d.arrive({ amount: -1250, name: "Joe's Pizza", bankCategory: "RESTAURANTS", date: "2026-12-27" });
      const view = await d.view();
      const r = view.rows.find((x) => x.row.id === id);
      expect(view.toReview).toContain(id);
      expect(r?.asIs).toBe(true);
      expect(r?.labels).toMatchObject({ type: "Spending", categoryId: d.category("restaurants"), shares: [{ person: ME, amount: -1250 }] });
    });

    test("G8 just me on a row that is already just yours: leaves To review, totals unchanged", async () => {
      await fresh();
      const before = await d.december();
      expect(before.toReview).toContain(d.row("whole-foods"));
      await d.ok({ kind: "review", rowId: d.row("whole-foods") });
      const after = await d.december();
      expect(after.toReview).not.toContain(d.row("whole-foods"));
      expect(after.totals).toEqual(before.totals);
    });

    test("G9 paired transfers skip To review and count once", async () => {
      await fresh();
      const before = (await d.december()).totals;
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") });
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("card-payment-out"), countedRowId: d.row("card-payment-in") });
      const after = await d.december();
      for (const id of ["chase-venmo-sushi", "card-payment-out", "card-payment-in"]) expect(after.toReview).not.toContain(d.row(id));
      expect(after.toReview).toContain(d.row("venmo-sam-sushi"));
      // The Chase side of the sushi and the card payment's checking side were counted as spending; now they're not.
      expect(before.totalPaid - after.totals.totalPaid).toBe(3200 + 150000);
    });

    test("G10 rows before Tab: not in To review, marked, still editable", async () => {
      await fresh();
      const view = await d.view();
      const nov = view.rows.find((r) => r.row.id === d.row("nov-dinner"));
      expect(nov?.row.beforeTab).toBe(true);
      expect(view.toReview).not.toContain(d.row("nov-dinner"));
      await d.ok({ kind: "setCategory", rowId: d.row("nov-dinner"), categoryId: d.category("bars") });
    });

    test("G11 edit a pre-Tab row to a split: counts as reviewed; that month's totals update", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("nov-dinner"), people: [ME, d.person("alex")] });
      const nov = await d.view({ from: "2026-11-01", to: "2026-11-30" });
      expect(nov.rows.find((r) => r.row.id === d.row("nov-dinner"))?.reviewed).toBe(true);
      expect(nov.totals.yourSpendByCategory[d.category("restaurants")]).toBe(6000);
      expect(nov.totals.paidForOthers).toBe(6000);
    });

    test("G12 starting balance Alex owes $40: shows on Alex; links can settle it", async () => {
      await fresh();
      const alex = d.person("alex");
      expect((await d.view()).personCards.find((c) => c.person === alex)?.owesYou).toBe(4000);
      const balance = { startingBalanceId: d.ids.startingBalances["alex-before-tab"] ?? "" };
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: balance }] });
      expect((await d.view()).personCards.find((c) => c.person === alex)?.owesYou).toBe(0);
      // It can be edited, but never below what's been paid back.
      expect(await d.refused({ kind: "setStartingBalance", id: balance.startingBalanceId, person: alex, amount: 3000, date: "2026-11-30" })).toMatch(/past what it owes/);
    });

    test("G13 any change: history shows who, when, before and after; undo restores it exactly", async () => {
      await fresh();
      const start = await d.state();
      const changes = [
        { kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam"), d.person("jordan")] },
        { kind: "link", paymentRowId: d.row("venmo-jordan-gift"), picks: [{ share: d.share("tickets", "jordan") }] },
        { kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("tickets", "alex") }, { share: d.share("tickets", "sam") }] },
        { kind: "removePerson", rowId: d.row("tickets"), person: d.person("jordan") },
        { kind: "paidInCash", share: d.share("tickets", "sam") },
        { kind: "splitCustom", rowId: d.row("dinner-tacos"), shares: [{ person: ME, amount: -6000 }, { person: d.person("alex"), amount: -2000 }] },
        { kind: "onMe", share: d.share("dinner-tacos", "alex") },
        { kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] },
        { kind: "refund", rowId: d.row("carbone-refund"), of: d.row("carbone") },
        { kind: "setCategory", rowId: d.row("whole-foods"), categoryId: d.category("restaurants") },
        { kind: "setNote", rowId: d.row("whole-foods"), note: "the big shop" },
        { kind: "review", rowId: d.row("venmo-fee") },
        { kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") },
        { kind: "createCategory", name: "Coffee", parentId: d.category("restaurants"), color: "amber" },
        { kind: "mergeCategory", from: d.category("entertainment"), into: d.category("concerts") },
        { kind: "mapBankCategory", name: "BARS", categoryId: d.category("restaurants") },
        { kind: "renamePerson", id: d.person("sam"), name: "Sammy Park" },
        { kind: "createPerson", name: "Riley Fox" },
        { kind: "setStartingBalance", person: d.person("sam"), amount: 1500, date: "2026-11-15" },
        { kind: "setType", rowId: d.row("carbone"), type: "Transfer" },
      ] as const;
      const entries = [];
      const states = [start];
      for (const c of changes) {
        const entry = await d.ok(c as never);
        expect(entry.who).toBe("user");
        expect(Date.parse(entry.at)).not.toBeNaN();
        expect(entry.what).not.toBe("");
        expect(entry.patches.length).toBeGreaterThan(0);
        entries.push(entry);
        states.push(await d.state());
      }
      // Undo newest first: each undo lands exactly on the state before that change.
      for (let i = entries.length - 1; i >= 0; i--) {
        const result = await d.undo(entries[i]?.id ?? "");
        expect(result.ok, `undo ${changes[i]?.kind}`).toBe(true);
        expect(await d.state(), `undo ${changes[i]?.kind}`).toEqual(states[i]);
      }
      expect(await d.state()).toEqual(start);
      // A change already undone can't be undone again.
      expect((await d.undo(entries[0]?.id ?? "")).ok).toBe(false);
    });

    test("G13 an undo is refused once the same thing changed again, and is itself undoable", async () => {
      await fresh();
      const first = await d.ok({ kind: "setCategory", rowId: d.row("whole-foods"), categoryId: d.category("restaurants") });
      const second = await d.ok({ kind: "setCategory", rowId: d.row("whole-foods"), categoryId: d.category("bars") });
      const refused = await d.undo(first.id);
      expect(refused).toEqual({ ok: false, error: "This changed again since: undo the newer change first" });
      const undo = await d.undo(second.id);
      if (!undo.ok || !undo.entry) throw new Error("undo refused");
      // In the change's own words and order: it undid Restaurants → Bars.
      expect(undo.entry).toMatchObject({ what: "Category", undid: true, before: "Restaurants", after: "Bars", undoes: second.id });
      const redo = await d.undo(undo.entry.id);
      expect(redo.ok && redo.entry?.what).toBe("Category");
      expect(redo.ok && redo.entry?.undid).toBeUndefined();
      expect((await d.view()).rows.find((r) => r.row.id === d.row("whole-foods"))?.labels.categoryId).toBe(d.category("bars"));
    });
  });

  describe("pairs stay paired (rule 5)", () => {
    test("G9 a paired row can't be retyped back into counting while it stays paired", async () => {
      await fresh();
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") });
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-transfer-in"), countedRowId: d.row("venmo-transfer-out") });
      const before = await d.december();
      expect(await d.refused({ kind: "setType", rowId: d.row("chase-venmo-sushi"), type: "Spending" })).toMatch(/: unpair it to make it Spending$/);
      expect(await d.refused({ kind: "notPayback", paymentRowId: d.row("chase-venmo-transfer-in") })).toMatch(/unpair it first/);
      expect(await d.refused({ kind: "setType", rowId: d.row("venmo-transfer-out"), type: "Spending" })).toMatch(/: unpair it to make it Spending$/);
      expect((await d.december()).totals).toEqual(before.totals);
      // Unpair first, and then it counts by type again.
      await d.ok({ kind: "unpair", hiddenRowId: d.row("chase-venmo-sushi") });
      expect((await d.december()).totals.totalPaid - before.totals.totalPaid).toBe(3200);
    });
  });

  describe("categories", () => {
    test("G4 a category whose child was merged away can still be merged and moved", async () => {
      await fresh();
      const shows = await d.ok({ kind: "createCategory", name: "Shows", parentId: null, color: "pink" });
      const showsId = shows.patches[0]?.slot.k === "category" ? shows.patches[0].slot.id : "";
      const indie = await d.ok({ kind: "createCategory", name: "Indie", parentId: showsId, color: "pink" });
      const indieId = indie.patches[0]?.slot.k === "category" ? indie.patches[0].slot.id : "";
      await d.ok({ kind: "mergeCategory", from: indieId, into: d.category("concerts") });
      await d.ok({ kind: "setParent", id: showsId, parentId: d.category("entertainment") });
      await d.ok({ kind: "setParent", id: showsId, parentId: null });
      await d.ok({ kind: "mergeCategory", from: showsId, into: d.category("bars") });
    });
  });

  test("G13 undo with an id that isn't a history entry's says so", async () => {
    await fresh();
    for (const id of ["-".repeat(36), "a".repeat(36), "not-an-id"]) expect(await d.undo(id)).toEqual({ ok: false, error: "There's nothing to undo" });
  });

  test("E6 a problem already in the data (the bank dropped a linked payment) doesn't block other changes", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex") }] });
    await testDb.db.update(schema.transactions).set({ removed: true }).where(eq(schema.transactions.id, d.row("venmo-alex-40")));
    await d.ok({ kind: "review", rowId: d.row("whole-foods") });
    await d.ok({ kind: "setCategory", rowId: d.row("tickets"), categoryId: d.category("concerts") });
    // A pair stored by something else without retyping its hidden row: also already there, also not blocking.
    await testDb.db
      .insert(schema.transferPairs)
      .values({ userId: d.userId, hiddenTransactionId: d.row("chase-venmo-32"), countedTransactionId: d.row("venmo-alex-32"), pairedBy: "rule" });
    await d.ok({ kind: "review", rowId: d.row("venmo-fee") });
    // A change that adds a problem of its own is still refused.
    expect(await d.refused({ kind: "splitCustom", rowId: d.row("whole-foods"), shares: [{ person: ME, amount: -100 }] })).toMatch(/left to place$/);
  });

  describe("an undo can't bring back what the bank dropped", () => {
    const drop = (rowId: string) => testDb.db.update(schema.transactions).set({ removed: true }).where(eq(schema.transactions.id, rowId));

    test("E6 undo can't relink a dropped payment, even while another link from it is still there", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
      await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
      const pay = d.row("venmo-alex-40");
      await d.ok({ kind: "link", paymentRowId: pay, picks: [{ share: d.share("tickets", "alex"), amount: 2000 }, { share: d.share("dinner-tacos", "alex"), amount: 2000 }] });
      const unlinked = await d.ok({ kind: "unlink", paymentRowId: pay, share: d.share("dinner-tacos", "alex") });
      await drop(pay);
      const before = (await d.view()).owedToYou;
      expect(await d.undo(unlinked.id)).toMatchObject({ ok: false });
      expect((await d.view()).owedToYou).toEqual(before);
    });

    test("D7 undo can't put a row in two pairs", async () => {
      await fresh();
      const sushi = d.row("venmo-sam-sushi");
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: sushi });
      const unpaired = await d.ok({ kind: "unpair", hiddenRowId: d.row("chase-venmo-sushi") });
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("venmo-jordan-32"), countedRowId: sushi });
      const before = (await d.december()).totals;
      expect(await d.undo(unpaired.id)).toEqual({ ok: false, error: "One of those rows is paired already: unpair it first" });
      // Nor hidden in one pair and counted in another.
      await d.ok({ kind: "unpair", hiddenRowId: d.row("venmo-jordan-32") });
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("venmo-alex-32"), countedRowId: d.row("chase-venmo-sushi") });
      // (Unpairing Jordan's also kept it apart from the sushi Venmo, so this undo is now refused as changed since: refused either way.)
      expect(await d.undo(unpaired.id)).toMatchObject({ ok: false });
      expect((await d.december()).totals.yourSpend).toBe(before.yourSpend);
    });

    test("D7 undo can't make a row hidden in one pair and counted in another", async () => {
      await fresh();
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") });
      const unpaired = await d.ok({ kind: "unpair", hiddenRowId: d.row("chase-venmo-sushi") });
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("venmo-alex-32"), countedRowId: d.row("chase-venmo-sushi") });
      const before = (await d.december()).totals;
      expect(await d.undo(unpaired.id)).toEqual({ ok: false, error: "One of those rows is paired already: unpair it first" });
      expect((await d.december()).totals).toEqual(before);
    });

    test("D7 undo can't re-pair with a row the bank dropped", async () => {
      await fresh();
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") });
      const unpaired = await d.ok({ kind: "unpair", hiddenRowId: d.row("chase-venmo-sushi") });
      await drop(d.row("venmo-sam-sushi"));
      const before = (await d.december()).totals;
      expect(await d.undo(unpaired.id)).toEqual({ ok: false, error: "A pair points at a row the bank dropped: unpair it first" });
      expect((await d.december()).totals).toEqual(before);
    });
  });

  describe("what the write path refuses", () => {
    test("A2 custom shares that don't add up are refused, with the gap; nothing is written", async () => {
      await fresh();
      const before = await d.state();
      const error = await d.refused({ kind: "splitCustom", rowId: d.row("tickets"), shares: [{ person: ME, amount: -10000 }, { person: d.person("alex"), amount: -9000 }] });
      expect(error).toBe("$10.00 left to place");
      expect(await d.state()).toEqual(before);
    });

    test("a change that isn't one Tab knows, or has the wrong shape, is refused", async () => {
      await fresh();
      expect(await d.refused({ kind: "dropTable" })).toBe("That change isn't one Tab knows");
      expect(await d.refused({ kind: "splitCustom", rowId: d.row("tickets"), shares: [{ person: ME, amount: -100.5 }] })).toBe("That change isn't one Tab knows");
      expect(await d.refused({ kind: "review", rowId: d.row("tickets"), extra: 1 })).toBe("That change isn't one Tab knows");
    });

    test("a change that changes nothing writes no history", async () => {
      await fresh();
      await d.ok({ kind: "review", rowId: d.row("tickets") });
      const again = await d.change({ kind: "review", rowId: d.row("tickets") });
      expect(again).toEqual({ ok: true, entry: null, loose: [] });
    });
  });
});
