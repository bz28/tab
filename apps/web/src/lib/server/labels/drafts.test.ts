import { schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { applyChange, applyUnits } from "@/lib/labels/apply";
import type { Change } from "@/lib/labels/changes";
import { draftUnit, parseDraft, rowVersion, type Draft } from "@/lib/labels/drafts";
import { carryLabels } from "@/lib/server/plaid/carry";

import { clearDraft, confirmDrafts, saveDraft, undoSave } from "./drafts";
import { history } from "./write-path";
import { december, type December } from "./test-helpers";

/**
 * To review's drafts on the made-up December (real Postgres): a card's answer
 * is saved as a draft and counts nowhere until Confirm sends the drafts you
 * keep through the one write path, as one batch, one history entry per card.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("R to review's drafts", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const draftsOf = (d: December) => async () => (await d.view()).drafts;
  /** The row as a screen reading it now shows it. */
  const seenNow = async (d: December, rowId: string) => {
    const state = await d.state();
    return { version: rowVersion(state, rowId), amount: state.ledger.rows.find((r) => r.id === rowId)?.amount ?? 0 };
  };
  const save = async (d: December, rowId: string, draft: Draft, seen?: { version: string; amount: number }) =>
    saveDraft(testDb.db, d.userId, rowId, draft, seen ?? (await seenNow(d, rowId)));
  const okSave = async (d: December, rowId: string, draft: Draft) => {
    const result = await save(d, rowId, draft);
    if (!result.ok) throw new Error(`draft refused: ${result.error}`);
    return result.draft;
  };
  /** A fresh December, with the To review rows these tests draft on checked to be there. */
  const fresh = async () => {
    const d = await december(testDb.db);
    const view = await d.view();
    for (const id of ["dinner-tacos", "venmo-alex-150", "venmo-to-jordan", "whole-foods"]) expect(view.toReview).toContain(d.row(id));
    return d;
  };
  const tacosWithAlex = (d: December): Draft => ({ answer: { kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] }, categoryId: d.category("gifts") });
  const alexPaysTacos = (d: December): Draft => ({
    answer: { kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("dinner-tacos", "alex"), amount: 4000 }] },
  });

  test("R1 a draft saves nothing that counts: totals, To review and history stay; it reads back on any device", async () => {
    const d = await fresh();
    const before = await d.view();
    const entries = (await history(testDb.db, d.userId)).length;
    const saved = await okSave(d, d.row("dinner-tacos"), tacosWithAlex(d));
    expect(saved).toMatchObject({ status: "ready", why: null });
    const after = await d.view();
    expect(after.totals).toEqual(before.totals);
    expect(after.owedToYou).toEqual(before.owedToYou);
    expect(after.toReview).toEqual(before.toReview);
    expect(after.state.ledger.labels).toEqual(before.state.ledger.labels);
    expect((await history(testDb.db, d.userId)).length).toBe(entries);
    // Another device reads the same draft: it's on the server, not in the browser.
    expect(after.drafts).toEqual([{ rowId: d.row("dinner-tacos"), draft: tacosWithAlex(d), seen: expect.objectContaining({ version: expect.any(String) }), status: "ready", why: null }]);
    // Saving again replaces it (one per row); clearing makes the card To do again.
    await okSave(d, d.row("dinner-tacos"), { answer: { kind: "justMe", rowId: d.row("dinner-tacos") } });
    expect(await draftsOf(d)()).toHaveLength(1);
    await clearDraft(testDb.db, d.userId, d.row("dinner-tacos"));
    expect(await draftsOf(d)()).toEqual([]);
    // Clearing again is done too: no draft is what was asked for.
    expect(await clearDraft(testDb.db, d.userId, d.row("dinner-tacos"))).toEqual({ ok: true });
  });

  test("R1 a draft is only ever about its own row, of yours, while To review holds it", async () => {
    const d = await fresh();
    const other = await fresh();
    // Someone else's row isn't here; an answer about another row isn't a draft for this one.
    expect(await save(d, other.row("dinner-tacos"), { answer: { kind: "justMe", rowId: other.row("dinner-tacos") } })).toEqual({ ok: false, error: "That row isn't here" });
    expect(await save(d, d.row("dinner-tacos"), { answer: { kind: "justMe", rowId: d.row("whole-foods") } })).toMatchObject({ ok: false });
    expect(parseDraft(d.row("dinner-tacos"), { answer: { kind: "createCategory", name: "x", parentId: null, color: "blue" } })).toBeNull();
    expect(parseDraft(d.row("dinner-tacos"), { answer: null })).toBeNull();
    expect(parseDraft(d.row("dinner-tacos"), { answer: null, categoryId: null })).toEqual({ answer: null, categoryId: null });
    // A row you already reviewed isn't To review's to draft.
    await d.ok({ kind: "justMe", rowId: d.row("whole-foods") });
    expect(await save(d, d.row("whole-foods"), { answer: { kind: "justMe", rowId: d.row("whole-foods") } })).toMatchObject({ ok: false, error: expect.stringContaining("isn't in To review") });
    expect(await draftsOf(other)()).toEqual([]);
  });

  test("R3 Confirm writes the drafts as one batch, one history entry per card (its answer and category together), the same as one by one", async () => {
    const d = await fresh();
    const one = await fresh();
    const drafts: [string, Draft][] = [
      [d.row("venmo-alex-150"), alexPaysTacos(d)],
      [d.row("dinner-tacos"), tacosWithAlex(d)],
      [d.row("venmo-to-jordan"), { answer: null, categoryId: d.category("gifts") }],
    ];
    for (const [rowId, draft] of drafts) await okSave(d, rowId, draft);
    const entries = (await history(testDb.db, d.userId)).length;
    const run = await confirmDrafts(testDb.db, d.userId, drafts.map(([id]) => id), "confirm");
    expect(run.refused).toEqual([]);
    expect(new Set(run.confirmed)).toEqual(new Set(drafts.map(([id]) => id)));
    // One entry per card, the split before the payback that links it (Confirm's order), the category in the split's entry.
    expect(run.entries.map((e) => e.entityId)).toEqual([d.row("dinner-tacos"), d.row("venmo-to-jordan"), d.row("venmo-alex-150")]);
    expect(run.entries[0]?.what).toContain("Category");
    expect((await history(testDb.db, d.userId)).length).toBe(entries + 3);
    expect(await draftsOf(d)()).toEqual([]);

    // The same answers, one change at a time, on a second December: the same labels, links and To review.
    const map = (c: Change): Change => JSON.parse(JSON.stringify(c).replaceAll(d.row("dinner-tacos"), one.row("dinner-tacos")).replaceAll(d.row("venmo-alex-150"), one.row("venmo-alex-150")).replaceAll(d.row("venmo-to-jordan"), one.row("venmo-to-jordan")).replaceAll(d.person("alex"), one.person("alex")).replaceAll(d.category("gifts"), one.category("gifts"))) as Change;
    await one.ok(map({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] }));
    await one.ok(map({ kind: "setCategory", rowId: d.row("dinner-tacos"), categoryId: d.category("gifts") }));
    await one.ok(map({ kind: "setCategory", rowId: d.row("venmo-to-jordan"), categoryId: d.category("gifts") }));
    await one.ok(map(alexPaysTacos(d).answer as Change));
    const [a, b] = [await d.view(), await one.view()];
    const rename = (text: string) =>
      [["dinner-tacos"], ["venmo-alex-150"], ["venmo-to-jordan"]].reduce((t, [id]) => t.replaceAll(one.row(id ?? ""), d.row(id ?? "")), text).replaceAll(one.person("alex"), d.person("alex")).replaceAll(one.category("gifts"), d.category("gifts"));
    const labelsOf = (v: typeof a, x: December) => ["dinner-tacos", "venmo-alex-150", "venmo-to-jordan"].map((id) => v.rows.find((r) => r.row.id === x.row(id))?.labels);
    expect(labelsOf(a, d)).toEqual(JSON.parse(rename(JSON.stringify(labelsOf(b, one)))));
    expect(a.totals.yourSpend).toBe(b.totals.yourSpend);
    expect(a.totals.paidForOthers).toBe(b.totals.paidForOthers);
    expect(a.owedToYou.total).toBe(b.owedToYou.total);
    expect(a.toReview.length).toBe(b.toReview.length);
  });

  test("R3 a batch of units is exactly one by one: the same end state and entries as applying each unit alone", async () => {
    const d = await fresh();
    const state = await d.state();
    const units = [tacosWithAlex(d), alexPaysTacos(d)].map((draft, i) => draftUnit(i === 0 ? d.row("dinner-tacos") : d.row("venmo-alex-150"), draft));
    const ctx = { who: "user" as const, at: "2026-12-30T16:00:00.000Z", newId: () => crypto.randomUUID() };
    const batch = applyUnits(state, units, ctx);
    let current = state;
    for (const unit of units) {
      let next = current;
      for (const c of unit) {
        const o = applyChange(next, c, ctx);
        if (!o.ok) throw new Error(o.error);
        next = o.state;
      }
      current = next;
    }
    expect(batch.refused).toEqual([]);
    expect(batch.entries).toHaveLength(2);
    expect(batch.state.ledger.labels).toEqual(current.ledger.labels);
    expect(batch.state.ledger.settlements).toEqual(current.ledger.settlements);
    expect(batch.state.reviewed).toEqual(current.reviewed);
  });

  test("R4 partial confirm: only the drafts you kept are written; the rest stay drafted, untouched", async () => {
    const d = await fresh();
    await okSave(d, d.row("dinner-tacos"), tacosWithAlex(d));
    await okSave(d, d.row("whole-foods"), { answer: { kind: "justMe", rowId: d.row("whole-foods") } });
    const run = await confirmDrafts(testDb.db, d.userId, [d.row("whole-foods")], "confirm");
    expect(run.confirmed).toEqual([d.row("whole-foods")]);
    const view = await d.view();
    expect(view.toReview).not.toContain(d.row("whole-foods"));
    expect(view.toReview).toContain(d.row("dinner-tacos"));
    expect(view.drafts).toEqual([{ rowId: d.row("dinner-tacos"), draft: tacosWithAlex(d), seen: expect.objectContaining({ version: expect.any(String) }), status: "ready", why: null }]);
  });

  test("R5 a payback drafted on a share only a drafted split makes: the preview says what moves, and Confirm writes the split first", async () => {
    const d = await fresh();
    await okSave(d, d.row("venmo-alex-150"), alexPaysTacos(d));
    await okSave(d, d.row("dinner-tacos"), tacosWithAlex(d));
    const before = await d.december();
    const preview = await confirmDrafts(testDb.db, d.userId, [d.row("venmo-alex-150"), d.row("dinner-tacos")], "preview");
    expect(preview.refused).toEqual([]);
    expect(preview.entries).toEqual([]);
    // Alex owed $0 on Los Tacos: the split makes $40.00 and the payback links all of it, so what he owes today doesn't move.
    expect(preview.changes.people).toEqual([]);
    // Your spend in December drops by Alex's half of Los Tacos.
    expect(preview.changes.months).toEqual([{ month: "2026-12", before: before.totals.yourSpend, after: before.totals.yourSpend - 4000 }]);
    // The preview wrote nothing.
    expect((await d.view()).drafts.map((x) => x.status)).toEqual(["ready", "ready"]);
    const run = await confirmDrafts(testDb.db, d.userId, [d.row("venmo-alex-150"), d.row("dinner-tacos")], "confirm");
    expect(run.refused).toEqual([]);
    expect(await d.open(d.share("dinner-tacos", "alex"))).toBe(0);
  });

  test("R4 unchecking the split a drafted payback needs: the payback is refused with why, and stays drafted", async () => {
    const d = await fresh();
    await okSave(d, d.row("venmo-alex-150"), alexPaysTacos(d));
    await okSave(d, d.row("dinner-tacos"), tacosWithAlex(d));
    const run = await confirmDrafts(testDb.db, d.userId, [d.row("venmo-alex-150")], "confirm");
    expect(run.confirmed).toEqual([]);
    expect(run.refused).toEqual([{ rowId: d.row("venmo-alex-150"), error: expect.any(String) }]);
    expect((await d.view()).drafts).toHaveLength(2);
  });

  test("R6 Confirm checks again: a share paid since is refused by name, and the rest still confirm", async () => {
    const d = await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await okSave(d, d.row("venmo-alex-150"), alexPaysTacos(d));
    await okSave(d, d.row("whole-foods"), { answer: { kind: "justMe", rowId: d.row("whole-foods") } });
    // Alex's Zelle pays the whole share on its own screen first.
    await d.ok({ kind: "link", paymentRowId: d.row("zelle-alex-110"), picks: [{ share: d.share("dinner-tacos", "alex"), amount: 4000 }] });
    const run = await confirmDrafts(testDb.db, d.userId, [d.row("venmo-alex-150"), d.row("whole-foods")], "confirm");
    expect(run.confirmed).toEqual([d.row("whole-foods")]);
    expect(run.refused).toEqual([{ rowId: d.row("venmo-alex-150"), error: expect.stringMatching(/./) }]);
    expect((await d.view()).drafts.map((x) => x.rowId)).toEqual([d.row("venmo-alex-150")]);
  });

  test("R2 a draft is never adjusted: labels changed elsewhere asks for another look; the bank's new amount says what changed; a dropped or paired row drops it", async () => {
    const d = await fresh();
    await okSave(d, d.row("dinner-tacos"), tacosWithAlex(d));
    await okSave(d, d.row("whole-foods"), { answer: { kind: "justMe", rowId: d.row("whole-foods") } });
    await okSave(d, d.row("venmo-to-jordan"), { answer: { kind: "justMe", rowId: d.row("venmo-to-jordan") } });

    // Its labels changed on its own screen: look again, and it waits out of Confirm.
    await d.ok({ kind: "setCategory", rowId: d.row("dinner-tacos"), categoryId: d.category("restaurants") });
    const tacos = (await d.view()).drafts.find((x) => x.rowId === d.row("dinner-tacos"));
    expect(tacos).toMatchObject({ status: "look", why: expect.stringContaining("changed somewhere else"), draft: tacosWithAlex(d) });
    expect((await confirmDrafts(testDb.db, d.userId, [d.row("dinner-tacos")], "confirm")).confirmed).toEqual([]);
    // Next on it again saves it as the row is now: ready.
    expect(await okSave(d, d.row("dinner-tacos"), tacosWithAlex(d))).toMatchObject({ status: "ready" });

    // The bank sends a new version with another amount: the draft moves with the row and says what changed.
    const next = await withUser(testDb.db, d.userId, async (tx) => {
      const [old] = await tx.select().from(s.transactions).where(eq(s.transactions.id, d.row("whole-foods")));
      if (!old) throw new Error("no row");
      const { id: _, createdAt: __, supersededById: ___, ...rest } = old;
      const [made] = await tx.insert(s.transactions).values({ ...rest, amountCents: -9100, version: old.version + 1 }).returning({ id: s.transactions.id });
      if (!made) throw new Error("no new version");
      await tx.update(s.transactions).set({ supersededById: made.id }).where(eq(s.transactions.id, old.id));
      await carryLabels(tx, d.userId, [{ fromRowId: old.id, toRowId: made.id }]);
      return made.id;
    });
    const moved = (await d.view()).drafts.find((x) => x.rowId === next);
    expect(moved).toMatchObject({ status: "look", why: "Whole Foods changed from $86.40 to $91.00 after you answered. Check it, then press Next." });

    // The bank drops a row: its draft is dropped (and goes at the next Confirm).
    await withUser(testDb.db, d.userId, (tx) => tx.update(s.transactions).set({ removed: true }).where(eq(s.transactions.id, d.row("venmo-to-jordan"))));
    expect((await d.view()).drafts.find((x) => x.rowId === d.row("venmo-to-jordan"))).toMatchObject({ status: "dropped", why: "The bank dropped Jordan Lee, so your answer was dropped." });
    await confirmDrafts(testDb.db, d.userId, [], "confirm");
    const left = await withUser(testDb.db, d.userId, (tx) => tx.select().from(s.reviewDrafts).where(and(eq(s.reviewDrafts.userId, d.userId), eq(s.reviewDrafts.transactionId, d.row("venmo-to-jordan")))));
    expect(left).toEqual([]);
  });

  test("R2 an answer from a screen that's behind still asks to look again: it never goes over a change made elsewhere", async () => {
    const d = await fresh();
    const tacos = d.row("dinner-tacos");
    // The laptop reads the row, then the phone changes it on its own screen.
    const laptopSaw = await seenNow(d, tacos);
    await okSave(d, tacos, tacosWithAlex(d));
    await d.ok({ kind: "setCategory", rowId: tacos, categoryId: d.category("restaurants") });
    // The laptop, still showing the row as it was, answers again.
    const saved = await save(d, tacos, { answer: { kind: "justMe", rowId: tacos } }, laptopSaw);
    expect(saved).toMatchObject({ ok: true, draft: { status: "look", why: expect.stringContaining("changed somewhere else") } });
    expect((await confirmDrafts(testDb.db, d.userId, [tacos], "confirm")).confirmed).toEqual([]);
  });

  test("R7 a payback drafted for a purchase in an earlier month: what changes names that month", async () => {
    const d = await fresh();
    const january = await d.arrive({ amount: 4000, name: "Alex Chen", bankCategory: null, date: "2027-01-05", account: "venmo" });
    const before = await d.december();
    await okSave(d, january, { answer: { kind: "paidBackFor", paymentRowId: january, from: { person: d.person("alex") }, picks: [{ rowId: d.row("whole-foods"), amount: 4000 }] } });
    const preview = await confirmDrafts(testDb.db, d.userId, [january], "preview");
    expect(preview.refused).toEqual([]);
    expect(preview.changes.months).toEqual([{ month: "2026-12", before: before.totals.yourSpend, after: before.totals.yourSpend - 4000 }]);
  });

  test("R11 two payments from someone new, both drafted by name: Confirm makes them once and confirms both", async () => {
    const d = await fresh();
    const first = await d.arrive({ amount: 2000, name: "Casey Fox", bankCategory: null, date: "2026-12-20", account: "venmo" });
    const second = await d.arrive({ amount: 1500, name: "Casey Fox", bankCategory: null, date: "2026-12-21", account: "venmo" });
    const paidFor = (paymentRowId: string, rowId: string, amount: number): Draft => ({
      answer: { kind: "paidBackFor", paymentRowId, from: { name: "Casey Fox" }, picks: [{ rowId, amount }] },
    });
    await okSave(d, first, paidFor(first, d.row("whole-foods"), 2000));
    // The second card answers by name too (the person exists only in the first card's plan).
    await okSave(d, second, paidFor(second, d.row("dinner-tacos"), 1500));
    const run = await confirmDrafts(testDb.db, d.userId, [first, second], "confirm");
    expect(run.refused).toEqual([]);
    expect(new Set(run.confirmed)).toEqual(new Set([first, second]));
    expect((await d.state()).ledger.people.filter((p) => p.name === "Casey Fox")).toHaveLength(1);
  });

  test("R2 a tie drafted, then answered elsewhere: the draft is dropped, never applied twice", async () => {
    const d = await fresh();
    const view = await d.view();
    const [tied, candidates] = Object.entries(view.ties)[0] ?? [];
    if (!tied || !candidates?.[0]) throw new Error("the made-up December has a tie");
    await okSave(d, tied, { answer: { kind: "pickTie", rowId: tied, pick: candidates[0] } });
    await d.ok({ kind: "pickTie", rowId: tied, pick: null });
    expect((await d.view()).drafts).toEqual([expect.objectContaining({ rowId: tied, status: "dropped" })]);
  });

  test("U6 Save's Undo: the batch undone together (one undo entry per card) and every answer back, not saved yet, exactly as before Save", async () => {
    const d = await fresh();
    const drafts: [string, Draft][] = [
      [d.row("venmo-alex-150"), alexPaysTacos(d)],
      [d.row("dinner-tacos"), tacosWithAlex(d)],
      [d.row("venmo-to-jordan"), { answer: null, categoryId: d.category("gifts") }],
    ];
    for (const [rowId, draft] of drafts) await okSave(d, rowId, draft);
    const before = await d.view();
    const run = await confirmDrafts(testDb.db, d.userId, drafts.map(([id]) => id), "confirm");
    expect(run.confirmed).toHaveLength(3);
    const entries = (await history(testDb.db, d.userId)).length;

    const undone = await undoSave(testDb.db, d.userId, run.entries.map((e) => e.id), drafts.map(([rowId, draft]) => ({ rowId, draft })));
    expect(undone).toMatchObject({ ok: true });
    if (!undone.ok) return;
    // One undo entry per card, newest first (the payback before the split it links), each naming the entry it put back.
    expect(undone.entries.map((e) => e.undoes)).toEqual([...run.entries].reverse().map((e) => e.id));
    expect((await history(testDb.db, d.userId)).length).toBe(entries + 3);
    expect(new Set(undone.restored)).toEqual(new Set(drafts.map(([id]) => id)));
    // Everything that counts is as it was before Save, and the answers are back, ready to save again.
    const after = await d.view();
    expect(after.state.ledger.labels).toEqual(before.state.ledger.labels);
    expect(after.state.ledger.settlements).toEqual(before.state.ledger.settlements);
    expect(after.totals).toEqual(before.totals);
    expect(after.owedToYou).toEqual(before.owedToYou);
    expect(new Set(after.toReview)).toEqual(new Set(before.toReview));
    expect(new Map(after.drafts.map((x) => [x.rowId, x]))).toEqual(new Map(before.drafts.map((x) => [x.rowId, x])));
    // And Save again saves them again.
    expect((await confirmDrafts(testDb.db, d.userId, drafts.map(([id]) => id), "confirm")).confirmed).toHaveLength(3);
  });

  test("U6 Save's Undo is all or nothing, only ever puts back answers for the rows it undid, and never twice", async () => {
    const d = await fresh();
    const tacos = d.row("dinner-tacos");
    const jordan = d.row("venmo-to-jordan");
    await okSave(d, tacos, tacosWithAlex(d));
    await okSave(d, jordan, { answer: null, categoryId: d.category("gifts") });
    const run = await confirmDrafts(testDb.db, d.userId, [tacos, jordan], "confirm");
    const ids = run.entries.map((e) => e.id);
    // Something changed one of them since: nothing is undone, and nothing comes back.
    await d.ok({ kind: "setCategory", rowId: jordan, categoryId: d.category("restaurants") });
    const state = await d.state();
    const refused = await undoSave(testDb.db, d.userId, ids, [{ rowId: tacos, draft: tacosWithAlex(d) }]);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("changed again") });
    expect(await d.state()).toEqual(state);
    expect(await draftsOf(d)()).toEqual([]);

    // Undoing only the split: an answer for a row it didn't undo isn't put back, and one that isn't an answer isn't either.
    const tacosEntry = run.entries.find((e) => e.entityId === tacos)?.id ?? "";
    const only = await undoSave(testDb.db, d.userId, [tacosEntry], [
      { rowId: tacos, draft: { answer: { kind: "createCategory", name: "x", parentId: null, color: "blue" } } },
      { rowId: jordan, draft: { answer: { kind: "justMe", rowId: jordan } } },
    ]);
    expect(only).toMatchObject({ ok: true, restored: [] });
    expect(await draftsOf(d)()).toEqual([]);
    // The same entries again: nothing to undo twice.
    expect(await undoSave(testDb.db, d.userId, [tacosEntry], [])).toMatchObject({ ok: false });
    expect(await undoSave(testDb.db, d.userId, [], [])).toEqual({ ok: false, error: "There's nothing to undo" });
    expect(await undoSave(testDb.db, d.userId, ["not-an-id"], [])).toEqual({ ok: false, error: "There's nothing to undo" });
  });

  test("U2 a draft says the row as it was answered (seen); saved again with it after a discard, a row changed since still asks you to look again", async () => {
    const d = await fresh();
    const tacos = d.row("dinner-tacos");
    const asked = await okSave(d, tacos, tacosWithAlex(d));
    // What the screen gets back is what it sent: the row as you answered it.
    expect(asked.seen).toEqual(await seenNow(d, tacos));
    // Discarded, then put back with the row as it was answered (Discard's Undo), when it was answered on an older version of
    // the row: look again, never ready, and it keeps that version.
    await clearDraft(testDb.db, d.userId, tacos);
    const older = { ...asked.seen, version: "0000000000000000" };
    const back = await save(d, tacos, tacosWithAlex(d), older);
    expect(back).toMatchObject({ ok: true, draft: { status: "look", seen: older } });
  });
});
