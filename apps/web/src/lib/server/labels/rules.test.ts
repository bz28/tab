import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { byRule, changedByYou, effectiveLabels, totals, NEW_YORK } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { rulePreview, ruleLines } from "@/lib/labels/rules";
import type { TabState } from "@/lib/labels/state";

import { ruleNoteWords, ruleSetWords } from "@/lib/tab/rule-words";
import { saveDraft } from "./drafts";
import { rowVersion } from "@/lib/labels/drafts";
import { december, type December } from "./test-helpers";

/**
 * Payee rules through the write path, on real Postgres (RU10–RU17): a rule is one slot, made, edited and deleted with
 * history and Undo, and applied as rows are read: nothing is written on its rows. Made-up payees and amounts only.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("payee rules", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  /** Three Kalshi payments and one payout on the checking account, one Kalshi on the card, all new since your start date. */
  async function kalshi() {
    const out1 = await d.arrive({ amount: -25000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "checking" });
    const out2 = await d.arrive({ amount: -12000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-17", account: "checking" });
    const payout = await d.arrive({ amount: 50000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "checking" });
    const card = await d.arrive({ amount: -8000, name: "KALSHI", bankCategory: "ENTERTAINMENT", date: "2026-12-20", account: "sapphire" });
    return { out1, out2, payout, card };
  }
  const rowOf = (state: TabState, id: string) => {
    const row = state.ledger.rows.find((r) => r.id === id);
    if (!row) throw new Error(`no row ${id}`);
    return row;
  };
  const typeOf = async (id: string) => {
    const state = await d.state();
    return effectiveLabels(state.ledger, rowOf(state, id)).type;
  };
  const toReview = async () => (await d.view()).toReview;

  test("RU10 a rule from one payment: that payment joins it, every other Kalshi follows, nothing is written on them, one Undo takes it all back", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const before = await d.state();
    await d.ok({ kind: "setType", rowId: k.out1, type: "Transfer" });
    const preview = rulePreview(await d.state(), { kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Transfer", category: null } });
    if (typeof preview === "string") throw new Error(preview);
    expect(preview.payee).toBe("Kalshi");
    // The one you're on reads from how it was before your tap; the rest from now. Newest first.
    expect(preview.changes.map((c) => [c.date, c.from, c.to])).toEqual([
      ["2026-12-29", expect.any(String), "Transfer"],
      ["2026-12-29", expect.any(String), "Transfer"],
      ["2026-12-20", "Spending", "Transfer"],
      ["2026-12-17", "Spending", "Transfer"],
    ]);
    // The payout was a merchant's refund as the bank had it.
    expect(preview.changes.find((c) => c.rowId === k.payout)?.from).toBe("Refund");
    expect(preview.changes.find((c) => c.rowId === k.out1)?.from).toBe("Spending");
    expect(preview.kept).toEqual([]);

    const entry = await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Transfer", category: null } });
    expect(entry.what).toBe("Rule made");
    expect(entry.after).toBe("Kalshi, Type → Transfer, any account");
    const state = await d.state();
    for (const id of Object.values(k)) {
      expect(byRule(state.ledger, rowOf(state, id))?.rule.payee.name).toBe("Kalshi");
      // Nothing of yours on them: the one you changed joined the rule.
      expect(changedByYou(state.ledger, rowOf(state, id))).toBe(false);
    }
    // The history entry is the rule's slot and that one payment's labels coming off: no row of the rule's is written.
    expect(entry.patches.map((p) => p.slot.k).sort()).toEqual(["labels", "rule"]);
    expect(ruleLines(state)).toEqual([expect.objectContaining({ payee: "Kalshi", sets: "Type → Transfer", scope: "Any account", answers: 4 })]);

    // One Undo: the rule goes, and the payment you changed is yours again, as you left it.
    expect((await d.undo(entry.id)).ok).toBe(true);
    expect(await typeOf(k.out1)).toBe("Transfer");
    expect(await typeOf(k.out2)).toBe("Spending");
    expect((await d.state()).ledger.rules).toEqual([]);
    expect(totals((await d.state()).ledger, { tz: NEW_YORK }).yourSpend).toBe(totals(before.ledger, { tz: NEW_YORK }).yourSpend - 25000);
  });

  test("RU11 payments a rule answers skip To review: its count drops by exactly the rule's rows, new ones included", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const waiting = await toReview();
    // The three purchases wait for you (the payout is a merchant's refund as the bank says: it never asks).
    const asking = [k.out1, k.out2, k.card];
    expect(waiting).toEqual(expect.arrayContaining(asking));
    await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Transfer", category: null } });
    expect(await toReview()).toEqual(waiting.filter((id) => !asking.includes(id)));
    expect((await toReview()).length).toBe(waiting.length - 3);
    // A new Kalshi payment: answered as it arrives.
    const fresh = await d.arrive({ amount: -10000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2027-01-02", account: "checking" });
    expect(await typeOf(fresh)).toBe("Transfer");
    expect(await toReview()).not.toContain(fresh);
    const view = (await d.view()).rows.find((r) => r.row.id === fresh);
    expect(view?.rule).toEqual({ id: expect.any(String), payee: "Kalshi", to: "Transfer", sets: "type" });
    expect(view?.asIs).toBe(true);
  });

  test("RU12 one rule per payee and account: a second asks to replace the first; on one account beats any account", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const first = await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Transfer", category: null } });
    const ask = await d.refused({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: null, category: { id: d.category("entertainment") } } });
    expect(ask).toBe("You have a rule for Kalshi already: replace it?");
    const replaced = await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: null, category: { id: d.category("entertainment") } }, replace: true });
    expect(replaced.what).toBe("Rule replaced");
    expect(replaced.before).toBe("Kalshi, Type → Transfer, any account");
    expect((await d.state()).ledger.rules?.map((r) => r.id)).not.toContain(first.entityId);
    expect(await typeOf(k.out1)).toBe("Spending");
    // A rule on the card only sits beside the any-account one, and wins there.
    await d.ok({ kind: "makeRule", rowId: k.card, onlyAccount: true, sets: { type: "Transfer", category: null } });
    expect(await typeOf(k.card)).toBe("Transfer");
    expect(await typeOf(k.out1)).toBe("Spending");
    expect((await d.state()).ledger.rules).toHaveLength(2);
  });

  test("RU13 Not this time: that one payment is yours, as it was without the rule, and asks you again; Undo hands it back", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Transfer", category: null } });
    const entry = await d.ok({ kind: "notThisTime", rowId: k.out2 });
    expect(entry.before).toBe("by your Kalshi rule");
    const state = await d.state();
    expect(changedByYou(state.ledger, rowOf(state, k.out2))).toBe(true);
    expect(await typeOf(k.out2)).toBe("Spending");
    expect(await toReview()).toContain(k.out2);
    // The rule still answers the others, and never this one again.
    expect(await typeOf(k.card)).toBe("Transfer");
    expect(await d.refused({ kind: "notThisTime", rowId: k.out2 })).toBe("No rule answers that payment");
    expect((await d.undo(entry.id)).ok).toBe(true);
    expect(await typeOf(k.out2)).toBe("Transfer");
  });

  test("RU14 deleting a rule puts its payments back exactly; a payment you changed stays yours; Undo brings the rule back", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const before = (await d.view()).rows.map((r) => [r.row.id, r.labels]);
    const made = await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Transfer", category: null } });
    await d.ok({ kind: "setCategory", rowId: k.card, categoryId: d.category("gifts") });
    const gone = await d.ok({ kind: "deleteRule", id: made.entityId });
    expect(gone.what).toBe("Rule deleted");
    const after = new Map((await d.view()).rows.map((r) => [r.row.id, r.labels]));
    for (const [id, labels] of before) if (id !== k.card) expect(after.get(id as string)).toEqual(labels);
    // The card's Kalshi you changed: the type the rule gave it when you changed it is yours now.
    expect(after.get(k.card)).toMatchObject({ type: "Transfer", categoryId: d.category("gifts") });
    expect((await d.undo(gone.id)).ok).toBe(true);
    expect(await typeOf(k.out1)).toBe("Transfer");
  });

  test("RU15 editing a rule: its account, type and category; the history says before and after; a second on the same scope is refused", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const made = await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Transfer", category: null } });
    const checking = (await d.state()).accounts.find((a) => a.name === "Chase Checking")?.id ?? null;
    const edit = await d.ok({ kind: "editRule", id: made.entityId, accountId: checking, sets: { type: "Transfer", category: { id: d.category("entertainment") } } });
    expect(edit.before).toBe("Kalshi, Type → Transfer, any account");
    expect(edit.after).toBe("Kalshi, Transfer · Entertainment, chase ··0193 only");
    expect(await typeOf(k.card)).toBe("Spending");
    expect(await typeOf(k.out1)).toBe("Transfer");
    expect(await d.refused({ kind: "editRule", id: made.entityId, accountId: checking, sets: { type: "Transfer", category: { id: d.category("entertainment") } } })).toBe("Nothing changed");
    expect(await d.refused({ kind: "editRule", id: made.entityId, accountId: null, sets: { type: null, category: null } })).toBe("Pick a type or a category for the rule to set");
    expect(await d.refused({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Refund", category: null } })).toBe("That change isn't one Tab knows");
  });

  test("RU16 a category a rule sets: merged, the rule follows it; archived, refused until the rule changes", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: null, category: { id: d.category("gifts") } } });
    const archive = await d.refused({ kind: "archiveCategory", id: d.category("gifts"), archived: true });
    expect(archive).toContain("Kalshi rule sets Gifts");
    await d.ok({ kind: "mergeCategory", from: d.category("gifts"), into: d.category("entertainment") });
    const state = await d.state();
    expect(state.ledger.rules?.[0]?.categoryId).toBe(d.category("entertainment"));
    expect(effectiveLabels(state.ledger, rowOf(state, k.out2)).categoryId).toBe(d.category("entertainment"));
  });

  test("RU17 a payment linked to shares, or a refund's charge, keeps its own answer: a rule never pulls a link out from under it", async () => {
    d = await december(testDb.db);
    // Alex's $70.00 Venmo for the tickets is linked: a rule on Alex's Venmos can't make it a Transfer.
    const linked = d.row("venmo-alex-tickets");
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: ["me", d.person("alex")] });
    await d.ok({ kind: "link", paymentRowId: linked, picks: [{ share: d.share("tickets", "alex") }] });
    await d.ok({ kind: "makeRule", rowId: d.row("venmo-alex-150"), onlyAccount: false, sets: { type: "Transfer", category: null } });
    const state = await d.state();
    const row = rowOf(state, linked);
    expect(state.ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === linked)).toBe(true);
    expect(byRule(state.ledger, row)).toBeNull();
    expect(effectiveLabels(state.ledger, row).type).toBe("Payback");
  });

  test("RU11 an answer waiting in To review on a payment a rule then answers asks you to look again, naming the rule", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const seen = { version: rowVersion(await d.state(), k.out2), amount: -12000 };
    const saved = await saveDraft(testDb.db, d.userId, k.out2, { answer: { kind: "splitEven", rowId: k.out2, people: ["me", d.person("alex")] } }, seen);
    expect(saved.ok).toBe(true);
    expect((await d.view()).drafts.find((x) => x.rowId === k.out2)?.status).toBe("ready");
    await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: "Transfer", category: null } });
    const draft = (await d.view()).drafts.find((x) => x.rowId === k.out2);
    expect(draft?.status).toBe("look");
    expect(draft?.why).toBe("Your Kalshi rule answers Kalshi now. Check your answer, then press Next to keep it.");
    // The rule and something else both moved (the card's Kalshi answered, then marked reviewed): the plain words.
    const card = { version: rowVersion(await d.state(), k.card), amount: -8000 };
    await d.ok({ kind: "deleteRule", id: (await d.state()).ledger.rules?.[0]?.id ?? "" });
    expect((await saveDraft(testDb.db, d.userId, k.card, { answer: { kind: "justMe", rowId: k.card } }, card)).ok).toBe(true);
    await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Transfer", category: null } });
    await d.ok({ kind: "review", rowId: k.card });
    expect((await d.view()).drafts.find((x) => x.rowId === k.card)?.why).toBe("KALSHI was changed somewhere else after you answered. Check your answer, then press Next to keep it.");
  });

  test("RU16 remapping the bank's category, or archiving where it lands, never writes a rule's answer onto its payments", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: null, category: { id: d.category("gifts") } } });
    await d.ok({ kind: "makeRule", rowId: k.card, onlyAccount: true, sets: { type: "Transfer", category: null } });
    const remap = await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
    // Other untouched Entertainment rows keep theirs written down, as ever; no Kalshi payment gets a label.
    const kalshiIds: string[] = Object.values(k);
    expect(remap.patches.filter((p) => p.slot.k === "labels" && kalshiIds.includes(p.slot.rowId))).toEqual([]);
    const state = await d.state();
    for (const id of Object.values(k)) {
      expect(changedByYou(state.ledger, rowOf(state, id)), id).toBe(false);
      expect(byRule(state.ledger, rowOf(state, id)), id).not.toBeNull();
    }
    expect(effectiveLabels(state.ledger, rowOf(state, k.out2)).categoryId).toBe(d.category("gifts"));
  });

  test("RU17 unpairing a payment a rule answers hands it back to the rule: never frozen as yours", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const rule = await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Transfer", category: null } });
    // The −$250.00 and a +$250.00 Kalshi on the card, paired by hand as money between your accounts, then unpaired.
    const back = await d.arrive({ amount: 25000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "sapphire" });
    await d.ok({ kind: "pairTransfer", hiddenRowId: k.out1, countedRowId: back });
    let state = await d.state();
    expect(changedByYou(state.ledger, rowOf(state, k.out1))).toBe(true);
    await d.ok({ kind: "unpair", hiddenRowId: k.out1 });
    state = await d.state();
    for (const id of [k.out1, back]) {
      expect(changedByYou(state.ledger, rowOf(state, id)), id).toBe(false);
      expect(byRule(state.ledger, rowOf(state, id))?.rule.id, id).toBe(rule.entityId);
      expect(effectiveLabels(state.ledger, rowOf(state, id)).type, id).toBe("Transfer");
    }
  });

  test("RU17 unpairing leaves a side the pair never labeled alone, and hands a paired side back whatever rule came or went while it was paired", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    // Same way: two Kalshi −$250.00 (the bank sent it twice). Only the hidden one takes the pair's Transfer.
    const twice = await d.arrive({ amount: -25000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "sapphire" });
    const rule = await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Transfer", category: null } });
    await d.ok({ kind: "pairTransfer", hiddenRowId: twice, countedRowId: k.out1 });
    await d.ok({ kind: "unpair", hiddenRowId: twice });
    let state = await d.state();
    for (const id of [twice, k.out1]) {
      expect(changedByYou(state.ledger, rowOf(state, id)), id).toBe(false);
      expect(byRule(state.ledger, rowOf(state, id))?.rule.id, id).toBe(rule.entityId);
    }
    // Paired with the rule in place, the rule deleted and a new one (with a category) made while paired, then unpaired.
    await d.ok({ kind: "pairTransfer", hiddenRowId: twice, countedRowId: k.out1 });
    await d.ok({ kind: "deleteRule", id: rule.entityId });
    const next = await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Transfer", category: { id: d.category("gifts") } }, replace: true });
    await d.ok({ kind: "unpair", hiddenRowId: twice });
    state = await d.state();
    expect(changedByYou(state.ledger, rowOf(state, twice))).toBe(false);
    expect(byRule(state.ledger, rowOf(state, twice))?.rule.id).toBe(next.entityId);
    expect(effectiveLabels(state.ledger, rowOf(state, twice)).categoryId).toBe(d.category("gifts"));
  });

  test("RU17 unpairing puts back exactly what a row had before the pair: a category you set, your own Transfer on a side the pair never touched", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const back = await d.arrive({ amount: 25000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "sapphire" });
    const twice = await d.arrive({ amount: -25000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "sapphire" });
    // Your Gifts on the −$250.00, then paired opposite ways with the +$250.00 and unpaired: Gifts, Spending, yours.
    await d.ok({ kind: "setCategory", rowId: k.out1, categoryId: d.category("gifts") });
    const mine = (await d.state()).ledger.labels[k.out1];
    await d.ok({ kind: "pairTransfer", hiddenRowId: k.out1, countedRowId: back });
    await d.ok({ kind: "unpair", hiddenRowId: k.out1 });
    let state = await d.state();
    expect(state.ledger.labels[k.out1]).toEqual(mine);
    expect(changedByYou(state.ledger, rowOf(state, back))).toBe(false);
    // Same way: your own Transfer on the hidden side and your Gifts on the counted one (the pair never labels it) stay yours.
    await d.ok({ kind: "setType", rowId: twice, type: "Transfer" });
    const yours = (await d.state()).ledger.labels[twice];
    await d.ok({ kind: "pairTransfer", hiddenRowId: twice, countedRowId: k.out1 });
    await d.ok({ kind: "unpair", hiddenRowId: twice });
    state = await d.state();
    expect(state.ledger.labels[twice]).toEqual(yours);
    expect(state.ledger.labels[k.out1]).toEqual(mine);
    expect(state.pairedOver).toEqual({});
  });

  test("RU17 unpairing a same-way pair leaves your own Transfer on the side it never labeled, and a refund paired, its charge changed since, still unpairs", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    const twice = await d.arrive({ amount: -25000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-29", account: "sapphire" });
    await d.ok({ kind: "setType", rowId: k.out1, type: "Transfer" });
    await d.ok({ kind: "setType", rowId: twice, type: "Transfer" });
    const counted = (await d.state()).ledger.labels[k.out1];
    await d.ok({ kind: "pairTransfer", hiddenRowId: twice, countedRowId: k.out1 });
    await d.ok({ kind: "unpair", hiddenRowId: twice });
    expect((await d.state()).ledger.labels[k.out1]).toEqual(counted);
    // A $20.00 refund of the Kalshi −$120.00, paired with a −$20.00 elsewhere; the charge made a Transfer while paired.
    const refund = await d.arrive({ amount: 2000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-18", account: "checking" });
    const other = await d.arrive({ amount: -2000, name: "Kalshi", bankCategory: "ENTERTAINMENT", date: "2026-12-18", account: "sapphire" });
    await d.ok({ kind: "refund", rowId: refund, of: k.out2 });
    await d.ok({ kind: "pairTransfer", hiddenRowId: refund, countedRowId: other });
    await d.ok({ kind: "setType", rowId: k.out2, type: "Transfer" });
    await d.ok({ kind: "unpair", hiddenRowId: refund });
    const state = await d.state();
    expect(state.pairs[refund]).toBeUndefined();
    expect(effectiveLabels(state.ledger, rowOf(state, refund)).refundOf).toBeUndefined();
  });

  test("RU20 a payment a rule answers that still waits in To review (money left to link) says so; a rule's type the row had already is still named", async () => {
    d = await december(testDb.db);
    const k = await kalshi();
    // A category rule on Kalshi reaches a new payout, untouched: a Payback with all of it left to link.
    const payout = await d.arrive({ amount: 7000, name: "Kalshi", bankCategory: null, date: "2026-12-30", account: "checking" });
    await d.ok({ kind: "makeRule", rowId: k.out1, onlyAccount: false, sets: { type: null, category: { id: d.category("gifts") } } });
    const view = (await d.view()).rows.find((r) => r.row.id === payout);
    expect(view?.rule).not.toBeNull();
    expect(view?.toReview).toBe(true);
    expect(ruleNoteWords(view ?? { toReview: false, row: { beforeTab: false } })).toBe("Answered by your rule. Something else still waits on it in To review.");
    // A Spending rule on Kalshi purchases (Spending already, as the bank had them): the note names it.
    await d.ok({ kind: "makeRule", rowId: k.out2, onlyAccount: false, sets: { type: "Spending", category: null }, replace: true });
    const card = (await d.view()).rows.find((r) => r.row.id === k.card);
    expect(card?.rule).toEqual({ id: expect.any(String), payee: "Kalshi", to: "Spending", sets: "type" });
    expect(ruleSetWords(card?.rule ?? { id: "", payee: "", to: "", sets: "type" })).toBe("Type set to Spending by your Kalshi rule");
  });
});
