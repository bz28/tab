import { schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { effectiveLabels, findRow, ME } from "@tab/ledger";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { applyChange, canUndo, undoProblem, undoRefusal } from "@/lib/labels/apply";
import { blockingEntries } from "@/lib/tab/views";
import { typesFor } from "@/lib/labels/changes";
import { pairChoices, refundChoices, rowSheet } from "@/lib/labels/sheets";

import { december, type December } from "./test-helpers";
import { history, preview } from "./write-path";

/**
 * Rows you add yourself (section Q of docs/test_cases.md) against a real
 * Postgres, on the made-up December: stored as rows of their own provider,
 * versioned on every edit, deleted and brought back through the one write
 * path with history, and counted by option A (never in your spend).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("rows you add", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const dinner = { amount: -6000, date: "2026-12-12", name: "Dinner at Lupa", how: "Cash" };
  /** Adds the $60 cash dinner; returns its row id. */
  const addDinner = async (extra: { categoryId?: string | null } = {}) => (await d.ok({ kind: "addRow", ...dinner, ...extra })).entityId;
  /** Every stored version of a row you added, oldest first. */
  const versions = (key: string) =>
    withUser(testDb.db, d.userId, (tx) =>
      tx
        .select({ id: s.transactions.id, version: s.transactions.version, amount: s.transactions.amountCents, removed: s.transactions.removed, accountId: s.transactions.accountId, raw: s.transactions.raw })
        .from(s.transactions)
        .where(and(eq(s.transactions.provider, "manual"), eq(s.transactions.providerTransactionId, key)))
        .orderBy(asc(s.transactions.version)),
    );
  const viewOf = async (rowId: string) => (await d.view()).rows.find((r) => r.row.id === rowId);
  const spend = async () => {
    const t = (await d.december()).totals;
    return { yourSpend: t.yourSpend, totalPaid: t.totalPaid, paidForOthers: t.paidForOthers };
  };

  test("Q5 add a $60 cash dinner in Restaurants: a row of its own (no account, what you entered as its raw), reviewed, in no spend total; Undo takes it away, and back", async () => {
    d = await december(testDb.db);
    const before = await spend();
    const entry = await d.ok({ kind: "addRow", ...dinner, categoryId: d.category("restaurants") });
    const id = entry.entityId;
    expect(entry.what).toBe("Added by you");
    expect(entry.after).toBe("Dinner at Lupa · −$60.00 · Dec 12, 2026 · Cash · Restaurants");
    expect(await versions(id)).toEqual([{ id, version: 1, amount: -6000, removed: false, accountId: null, raw: { name: "Dinner at Lupa", amount_cents: -6000, date: "2026-12-12", how: "Cash" } }]);
    const view = await viewOf(id);
    expect(view?.row).toMatchObject({ accountId: null, added: { how: "Cash", key: id }, name: "Dinner at Lupa", postedDate: "2026-12-12", beforeTab: false });
    expect(view).toMatchObject({ reviewed: true, toReview: false, labels: { type: "Spending", categoryId: d.category("restaurants") } });
    expect(await spend()).toEqual(before);
    // Undo: gone from everything (stored, marked removed); undoing that brings it back as it was.
    const undone = await d.undo(entry.id);
    expect(undone.ok).toBe(true);
    expect(await viewOf(id)).toBeUndefined();
    expect((await versions(id)).map((v) => v.removed)).toEqual([true]);
    if (!undone.ok || !undone.entry) throw new Error("no undo entry");
    expect((await d.undo(undone.entry.id)).ok).toBe(true);
    expect((await viewOf(id))?.labels.categoryId).toBe(d.category("restaurants"));
  });

  test("Q6 split it 3 ways and link Alex's $20 Venmo to his share: Alex and Sam owed $20 each, then Alex nothing; your spend and total paid never move", async () => {
    d = await december(testDb.db);
    const before = await spend();
    const owedBefore = (await d.view()).owedToYou.byPerson;
    const id = await addDinner();
    await d.ok({ kind: "splitEven", rowId: id, people: [ME, d.person("alex"), d.person("sam")] });
    let owed = (await d.view()).owedToYou.byPerson;
    expect((owed[d.person("alex")] ?? 0) - (owedBefore[d.person("alex")] ?? 0)).toBe(2000);
    expect((owed[d.person("sam")] ?? 0) - (owedBefore[d.person("sam")] ?? 0)).toBe(2000);
    expect(await spend()).toEqual(before);
    const venmo = await d.arrive({ amount: 2000, name: "Alex Chen", bankCategory: null, date: "2026-12-13", account: "venmo" });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: id, person: d.person("alex") } }] });
    owed = (await d.view()).owedToYou.byPerson;
    expect(owed[d.person("alex")]).toBe(owedBefore[d.person("alex")]);
    expect(await spend()).toEqual(before);
  });

  test("Q7 edit it to $66: the next version is stored (the first kept), the split re-splits and the link stays; its history keeps every step; Undo puts the first version back", async () => {
    d = await december(testDb.db);
    const id = await addDinner();
    await d.ok({ kind: "splitEven", rowId: id, people: [ME, d.person("alex"), d.person("sam")] });
    const venmo = await d.arrive({ amount: 2000, name: "Alex Chen", bankCategory: null, date: "2026-12-13", account: "venmo" });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: id, person: d.person("alex") } }] });
    await d.ok({ kind: "setNote", rowId: id, note: "Sam's birthday" });

    const edit = await d.ok({ kind: "editRow", rowId: id, ...dinner, amount: -6600, name: "Dinner at Lupa, with tip" });
    const next = edit.entityId;
    expect(next).not.toBe(id);
    expect(edit).toMatchObject({ what: "Edited", before: "Dinner at Lupa · −$60.00 · Dec 12, 2026 · Cash", after: "Dinner at Lupa, with tip · −$66.00 · Dec 12, 2026 · Cash" });
    expect((await versions(id)).map((v) => ({ id: v.id, version: v.version, amount: v.amount, removed: v.removed }))).toEqual([
      { id, version: 1, amount: -6000, removed: true },
      { id: next, version: 2, amount: -6600, removed: false },
    ]);
    const view = await d.view();
    expect(view.rows.find((r) => r.row.id === id)).toBeUndefined();
    const now = view.rows.find((r) => r.row.id === next);
    expect(now?.labels.shares).toEqual([
      { person: ME, amount: -2200 },
      { person: d.person("alex"), amount: -2200 },
      { person: d.person("sam"), amount: -2200 },
    ]);
    expect(now?.note).toBe("Sam's birthday");
    expect(view.state.ledger.settlements).toContainEqual({ kind: "link", paymentRowId: venmo, share: { rowId: next, person: d.person("alex") }, amount: 2000 });
    // The row's history is about every version of it.
    expect((await history(testDb.db, d.userId, next)).map((e) => e.what)).toEqual(["Added by you", "Split", "Linked", "Note", "Edited"]);

    const undone = await d.undo(edit.id);
    expect(undone.ok).toBe(true);
    expect((await versions(id)).map((v) => v.removed)).toEqual([false, true]);
    const back = await d.view();
    expect(back.rows.find((r) => r.row.id === id)?.labels.shares.map((x) => x.amount)).toEqual([-2000, -2000, -2000]);
    expect(back.state.ledger.settlements).toContainEqual({ kind: "link", paymentRowId: venmo, share: { rowId: id, person: d.person("alex") }, amount: 2000 });
    // Editing again stores version 3: no version is ever overwritten.
    const again = await d.ok({ kind: "editRow", rowId: id, ...dinner, amount: -6300 });
    expect((await versions(id)).map((v) => [v.version, v.amount, v.removed])).toEqual([
      [1, -6000, true],
      [2, -6600, true],
      [3, -6300, false],
    ]);
    expect(again.entityId).not.toBe(next);
  });

  test("Q5 Q7 Undo of an Add, or of a change, never leaves a split or a link on a version that's gone: it's refused until the newer change is undone", async () => {
    d = await december(testDb.db);
    const venmo = await d.arrive({ amount: 2000, name: "Alex Chen", bankCategory: null, date: "2026-12-13", account: "venmo" });
    const words = "Something was done to that payment since (a split, a link, a note): undo that first";
    // (a) Added with no category, split, Alex's Venmo linked: undoing the Add is refused, and nothing moves.
    const added = await d.ok({ kind: "addRow", ...dinner });
    await d.ok({ kind: "splitEven", rowId: added.entityId, people: [ME, d.person("alex"), d.person("sam")] });
    const link = await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: added.entityId, person: d.person("alex") } }] });
    const before = await d.state();
    // History offers no Undo it would refuse: the button asks the write path's own undo.
    expect(canUndo(before, added.patches)).toBe(false);
    expect(await d.undo(added.id)).toEqual({ ok: false, error: words });
    expect(await d.state()).toEqual(before);
    // Undo the newer changes first, then the Add goes.
    expect((await d.undo(link.id)).ok).toBe(true);
    const split = (await history(testDb.db, d.userId, added.entityId)).find((e) => e.what === "Split");
    expect((await d.undo(split?.id ?? "")).ok).toBe(true);
    expect((await d.undo(added.id)).ok).toBe(true);
    expect((await viewOf(venmo))?.left).toBe(2000);
    // (b) Changed to $66, then the Venmo linked to the new version: undoing the change is refused.
    const id = await addDinner();
    await d.ok({ kind: "splitEven", rowId: id, people: [ME, d.person("alex"), d.person("sam")] });
    const edit = await d.ok({ kind: "editRow", rowId: id, ...dinner, amount: -6600 });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: edit.entityId, person: d.person("alex") } }] });
    expect(canUndo(await d.state(), edit.patches)).toBe(false);
    expect(await d.undo(edit.id)).toEqual({ ok: false, error: words });
    expect((await viewOf(edit.entityId))?.labels.shares).toHaveLength(3);
  });

  test("Q7 money out becomes money in only while it's just yours and nothing's linked; it starts over as is", async () => {
    d = await december(testDb.db);
    const id = await addDinner();
    await d.ok({ kind: "splitEven", rowId: id, people: [ME, d.person("sam")] });
    expect(await d.refused({ kind: "editRow", rowId: id, ...dinner, amount: 6000 })).toBe(
      "It's split or linked: make it just you and take off its paybacks first, then switch money out and money in",
    );
    await d.ok({ kind: "justMe", rowId: id });
    const flipped = (await d.ok({ kind: "editRow", rowId: id, ...dinner, amount: 6000, name: "Sold the bike" })).entityId;
    const view = await viewOf(flipped);
    expect(view?.labels).toMatchObject({ type: "Payback", shares: [{ person: ME, amount: 6000 }] });
    expect(view?.left).toBe(6000);
  });

  test("Q8 delete it: the row and everything on it go, Alex's linked Venmo comes loose ($20 left again); Undo brings all of it back", async () => {
    d = await december(testDb.db);
    const id = await addDinner();
    await d.ok({ kind: "splitEven", rowId: id, people: [ME, d.person("alex"), d.person("sam")] });
    const venmo = await d.arrive({ amount: 2000, name: "Alex Chen", bankCategory: null, date: "2026-12-13", account: "venmo" });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: id, person: d.person("alex") } }] });
    const owedBefore = (await d.view()).owedToYou.total;

    const gone = await d.ok({ kind: "deleteRow", rowId: id });
    expect(gone).toMatchObject({ what: "Deleted", before: "Dinner at Lupa · −$60.00 · Dec 12, 2026 · Cash", after: "none" });
    const view = await d.view();
    expect(view.rows.find((r) => r.row.id === id)).toBeUndefined();
    expect(view.state.ledger.settlements.some((x) => "rowId" in x.share && x.share.rowId === id)).toBe(false);
    const payment = view.rows.find((r) => r.row.id === venmo);
    expect(payment?.left).toBe(2000);
    expect(payment?.loose).toEqual([{ kind: "link", share: { rowId: id, person: d.person("alex") }, amount: 2000 }]);
    // Its words say what happened to the purchase, never "A row … changed".
    expect(rowSheet(view.state, venmo)?.loose.map((l) => l.words)).toEqual(["Alex Chen's $20.00 payback is no longer linked: the payment it paid for was deleted"]);
    expect(view.owedToYou.total).toBe(owedBefore - 2000);
    // Stored still: marked removed, never deleted, and nothing in the database points at it but history.
    expect((await versions(id)).map((v) => v.removed)).toEqual([true]);
    const [{ shares }] = (await withUser(testDb.db, d.userId, (tx) => tx.execute<{ shares: number }>(sql`select count(*)::int as shares from shares where transaction_id = ${id}`))) as unknown as [{ shares: number }];
    expect(shares).toBe(0);

    const undone = await d.undo(gone.id);
    expect(undone.ok).toBe(true);
    const back = await d.view();
    expect(back.rows.find((r) => r.row.id === id)?.labels.shares).toHaveLength(3);
    expect(back.rows.find((r) => r.row.id === venmo)).toMatchObject({ left: 0, loose: [] });
    expect(back.owedToYou.total).toBe(owedBefore);
  });

  test("Q18 Undo is offered only while it works: not after the Delete's flag was answered, nor onto a bank row's version that's gone", async () => {
    d = await december(testDb.db);
    const id = await addDinner();
    await d.ok({ kind: "splitEven", rowId: id, people: [ME, d.person("alex")] });
    const venmo = await d.arrive({ amount: 2000, name: "Alex Chen", bankCategory: null, date: "2026-12-13", account: "venmo" });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: id, person: d.person("alex") } }] });
    const gone = await d.ok({ kind: "deleteRow", rowId: id });
    expect(canUndo(await d.state(), gone.patches)).toBe(true);
    await d.ok({ kind: "dismissLoose", rowId: venmo, item: { kind: "link", share: { rowId: id, person: d.person("alex") }, amount: 2000 } });
    expect(undoProblem(await d.state(), gone.patches)).toBe("This changed again since: undo the newer change first");
    // The Deleted screen lists what to undo first, with its own Undo: the answered flag on Alex's Venmo.
    const historyNow = await history(testDb.db, d.userId);
    const goneEntry = historyNow.find((e) => e.id === gone.id);
    if (!goneEntry) throw new Error("no entry");
    expect(blockingEntries(historyNow, goneEntry).map((e) => e.what)).toEqual(["Handled"]);
    // Nothing on a payment moved, yet it can't come back (Riley, on only its split, removed since): the Deleted screen gives the write path's reason.
    const riley = (await d.ok({ kind: "createPerson", name: "Riley Kim" })).entityId;
    const solo = await addDinner();
    await d.ok({ kind: "splitEven", rowId: solo, people: [ME, riley] });
    const soloGone = await d.ok({ kind: "deleteRow", rowId: solo });
    await d.ok({ kind: "deletePerson", id: riley });
    expect(undoRefusal(await d.state(), soloGone.patches)).not.toBeNull();
    // ...and lists removing Riley, with its Undo; undoing that lets the Delete be undone.
    const later = await history(testDb.db, d.userId);
    const soloEntry = later.find((e) => e.id === soloGone.id);
    if (!soloEntry) throw new Error("no entry");
    const blocking = blockingEntries(later, soloEntry);
    expect(blocking.map((e) => [e.what, e.before])).toEqual([["Removed", "Riley Kim"]]);
    expect((await d.undo(blocking[0]?.id ?? "")).ok).toBe(true);
    expect(canUndo(await d.state(), soloGone.patches)).toBe(true);
    // Riley again, removed this time by undoing "New person" (an undo that stands): listed too, and undoing it works.
    const riley2 = await d.ok({ kind: "createPerson", name: "Riley Moss" });
    const solo2 = await addDinner();
    await d.ok({ kind: "splitEven", rowId: solo2, people: [ME, riley2.entityId] });
    const solo2Gone = await d.ok({ kind: "deleteRow", rowId: solo2 });
    expect((await d.undo(riley2.id)).ok).toBe(true);
    expect(canUndo(await d.state(), solo2Gone.patches)).toBe(false);
    const after2 = await history(testDb.db, d.userId);
    const blocking2 = blockingEntries(after2, after2.find((e) => e.id === solo2Gone.id) ?? solo2Gone);
    expect(blocking2.map((e) => e.what)).toEqual(["Undid: New person"]);
    expect((await d.undo(blocking2[0]?.id ?? "")).ok).toBe(true);
    expect(canUndo(await d.state(), solo2Gone.patches)).toBe(true);
    // Sam paid his share another way, with another share in the same payment; the payment removed since: listed.
    const solo3 = await addDinner();
    const other = await addDinner();
    for (const rowId of [solo3, other]) await d.ok({ kind: "splitEven", rowId, people: [ME, d.person("sam")] });
    const cash = await d.ok({ kind: "paidAnotherWay", person: d.person("sam"), amount: 6000, date: "2026-12-14", how: "Cash", shares: [{ rowId: solo3, person: d.person("sam") }, { rowId: other, person: d.person("sam") }] });
    const solo3Gone = await d.ok({ kind: "deleteRow", rowId: solo3 });
    await d.ok({ kind: "removeCashPayment", id: cash.entityId });
    expect(canUndo(await d.state(), solo3Gone.patches)).toBe(false);
    const after3 = await history(testDb.db, d.userId);
    expect(blockingEntries(after3, after3.find((e) => e.id === solo3Gone.id) ?? solo3Gone).map((e) => e.what)).toEqual(["Payment removed"]);
    // A bank row's labels carried to its next version (the sync), then the old version superseded: nothing to put them back on.
    const state = await d.state();
    const tacos = d.row("dinner-tacos");
    await d.ok({ kind: "splitEven", rowId: tacos, people: [ME, d.person("sam")] });
    const next = await d.arrive({ amount: -8000, name: "Los Tacos No. 1", bankCategory: "FOOD_AND_DRINK", date: "2026-12-10" });
    const carried = applyChange(await d.state(), { kind: "carryOver", fromRowId: tacos, toRowId: next }, { who: "sync", at: "2026-12-31T12:00:00.000Z", newId: () => "x" });
    if (!carried.ok || !carried.entry) throw new Error("not carried");
    const superseded = { ...carried.state, ledger: { ...carried.state.ledger, rows: carried.state.ledger.rows.filter((r) => r.id !== tacos) } };
    expect(undoProblem(superseded, carried.entry.patches)).toBe("That version of this payment is gone, so there's nothing to put it back on");
    expect(state.ledger.rows.some((r) => r.id === tacos)).toBe(true);
  });

  test("Q9 the bank's rows are never edited or deleted: the write path refuses, and so does the database", async () => {
    d = await december(testDb.db);
    const tacos = d.row("dinner-tacos");
    const words = "Only payments you added can be changed or deleted: the bank's stay as it sent them";
    expect(await d.refused({ kind: "editRow", rowId: tacos, ...dinner })).toBe(words);
    expect(await d.refused({ kind: "deleteRow", rowId: tacos })).toBe(words);
    // What you entered is never edited either: an edit is a new version.
    const id = await addDinner();
    await expect(withUser(testDb.db, d.userId, (tx) => tx.update(s.transactions).set({ amountCents: -1 }).where(eq(s.transactions.id, id)))).rejects.toThrow();
    // A row you added is on no account; a bank row always on one.
    await expect(
      withUser(testDb.db, d.userId, (tx) =>
        tx.insert(s.transactions).values({ userId: d.userId, accountId: null, provider: "plaid", providerTransactionId: "x", amountCents: -100, currency: "USD", pending: false, raw: {} }),
      ),
    ).rejects.toThrow();
  });

  test("Q10 what you type is checked, in words", async () => {
    d = await december(testDb.db);
    const bad: [Record<string, unknown>, string][] = [
      [{ amount: 0 }, "Type how much it was"],
      [{ amount: -100_000_001 }, "Keep it under $1,000,000.00"],
      [{ date: "2026-02-30" }, "Pick a real date"],
      [{ name: "  " }, "Say what it was"],
      [{ how: "" }, "Say how you paid"],
      [{ amount: 500, how: "" }, "Say how you got it"],
      [{ amount: 500, categoryId: d.category("restaurants") }, "Money in has no category"],
      [{ categoryId: "00000000-0000-4000-8000-000000000000" }, "That category isn't here"],
    ];
    for (const [fields, words] of bad) expect(await d.refused({ kind: "addRow", ...dinner, ...fields }), JSON.stringify(fields)).toBe(words);
    await d.ok({ kind: "archiveCategory", id: d.category("travel"), archived: true });
    expect(await d.refused({ kind: "addRow", ...dinner, categoryId: d.category("travel") })).toBe("Travel is archived: bring it back to use it");
    // Shape: an unknown field, or a number that isn't whole cents, isn't a change at all.
    expect(await d.refused({ kind: "addRow", ...dinner, accountId: d.ids.accounts.sapphire })).toBe("That change isn't one Tab knows");
    expect(await d.refused({ kind: "addRow", ...dinner, amount: -60.5 })).toBe("That change isn't one Tab knows");
  });

  test("Q4 Q11 money in you added pays shares back like any money in; it's never a transfer or a refund, never in the refund or pair lists, never paired or refunded", async () => {
    d = await december(testDb.db);
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("sam")] });
    const cash = (await d.ok({ kind: "addRow", amount: 4000, date: "2026-12-14", name: "Sam, cash for tacos", how: "Cash" })).entityId;
    const state = await d.state();
    const row = findRow(state.ledger, cash);
    if (!row) throw new Error("no row");
    expect(effectiveLabels(state.ledger, row).type).toBe("Payback");
    expect(typesFor(row)).toEqual(["Income", "Payback"]);
    // The Link sheet offers only these (no Transfer or Refund button): its row carries the same list.
    expect(rowSheet(state, cash)?.row.types).toEqual(["Income", "Payback"]);
    expect((await viewOf(cash))?.canPayBack).toBe(true);
    await d.ok({ kind: "linkToPerson", paymentRowId: cash, person: d.person("sam") });
    expect(await d.open(d.share("dinner-tacos", "sam"))).toBe(0);
    expect(await d.refused({ kind: "setType", rowId: cash, type: "Transfer" })).toBe("A payment you added is Spending, Income or a Payback: never a transfer or a refund");
    expect(await d.refused({ kind: "setType", rowId: cash, type: "Spending" })).toBe("Spending is money out");
    expect((await preview(testDb.db, d.userId, { kind: "refund", rowId: cash, of: d.row("dinner-tacos") })).ok).toBe(false);
    // Not a charge a bank refund can pick, nor a row to pair with.
    const dinnerId = await addDinner();
    expect(refundChoices(await d.state(), d.row("carbone-refund"))?.charges.map((c) => c.id)).not.toContain(dinnerId);
    expect(await d.refused({ kind: "refund", rowId: d.row("carbone-refund"), of: dinnerId })).toBe("A payment you added can't be refunded: change or delete it instead");
    const transfer = await d.arrive({ amount: 6000, name: "Transfer from savings", bankCategory: "TRANSFER_IN", date: "2026-12-12", account: "checking" });
    await d.ok({ kind: "setType", rowId: transfer, type: "Transfer" });
    expect(pairChoices(await d.state(), transfer)?.choices.map((c) => c.row.id)).not.toContain(dinnerId);
    expect(await d.refused({ kind: "pairTransfer", hiddenRowId: transfer, countedRowId: dinnerId })).toBe("A payment you added is never the same money as a bank row");
    // The sync's pairing pairs December's own transfers, never a row you added.
    const run = await d.pair();
    expect(run.paired.length).toBeGreaterThan(0);
    expect(run.paired.flatMap((e) => e.rows)).not.toContain(dinnerId);
    expect(run.paired.flatMap((e) => e.rows)).not.toContain(cash);
  });

  test("Q12 another user's row you added isn't here: they can't edit, delete, split or undo it", async () => {
    d = await december(testDb.db);
    const id = await addDinner();
    const other = await december(testDb.db);
    expect(await other.refused({ kind: "editRow", rowId: id, ...dinner, amount: -1 })).toBe("That row isn't here");
    expect(await other.refused({ kind: "deleteRow", rowId: id })).toBe("That row isn't here");
    expect(await other.refused({ kind: "splitEven", rowId: id, people: [ME] })).toBe("That row isn't here");
    expect((await other.view()).rows.some((r) => r.row.id === id)).toBe(false);
    expect(await history(testDb.db, other.userId, id)).toEqual([]);
  });
});
