import { schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { inArray } from "drizzle-orm";
import { effectiveLabels, indexLedger, leftOnPayment, ME, NEW_YORK, openOn, openSharesOf, refundsOf, settledOn, suggestPayback, type RowId } from "@tab/ledger";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { likelyCategories } from "@/lib/labels/likely";
import { rowVersion, type Draft, type DraftView } from "@/lib/labels/drafts";
import { chargeLines, onlyDrafted, plannedCharges, plannedPurchases, purchasesFor, purchasesWithDrafts } from "@/lib/labels/lists";
import { rowSheet, openShares } from "@/lib/labels/sheets";
import type { TabState } from "@/lib/labels/state";
import { december, TODAY, whole, type December } from "@/lib/server/labels/test-helpers";
import type { TabRead } from "@/lib/server/labels/read";
import { periodAround } from "@/lib/tab/period";
import { draftedRows, plannedState, reviewQueue } from "@/lib/tab/review";
import type { ScreenKey, TabView } from "@/lib/tab/screen";

import { activityMore, screenOf } from "./screens";

/**
 * V1–V3: each screen gets a slice of your state (the rows it shows, one step from them, and their refunds), never
 * your whole history, and everything the browser works out from that slice is what it would work out from the whole:
 * every row's labels, what's owed and settled on its shares, "$X left", its refunds, its fingerprint for drafts, the
 * row's sheet, and To review's drafts planned in (the lists money in picks from, who a payment pays back).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

/** What the screens read about one row, from a state. */
function rowFacts(state: TabState, rowId: RowId) {
  const ledger = state.ledger;
  const row = ledger.rows.find((r) => r.id === rowId);
  if (!row) return null;
  const labels = effectiveLabels(ledger, row);
  const at = indexLedger(ledger);
  return {
    labels,
    shares: labels.shares.map((s) => ({ person: s.person, open: openOn(ledger, { rowId, person: s.person }), settled: settledOn(ledger, { rowId, person: s.person }) })),
    left: row.amount > 0 ? leftOnPayment(ledger, rowId, at) : null,
    refunds: refundsOf(ledger, rowId).map((r) => r.id),
    version: rowVersion(state, rowId),
    reviewed: !!state.reviewed[rowId],
    note: state.notes[rowId] ?? null,
    pair: state.pairs[rowId] ?? Object.entries(state.pairs).find(([, c]) => c === rowId)?.[0] ?? null,
    loose: state.loose[rowId] ?? [],
  };
}

const ready = (rowId: RowId, draft: Draft): DraftView => ({ rowId, draft, seen: { version: "v", amount: 0 }, status: "ready", why: null });

describe.skipIf(!serverUrl)("V1–V3 a screen's slice answers as your whole state does", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  let tab: TabRead;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    d = await december(testDb.db);
    await d.addNovember();
    // Something on most kinds of row: a split with a payback linked, cash, a refund, a pair, a note.
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-tickets"), picks: [{ share: d.share("tickets", "alex") }] });
    await d.ok({ kind: "paidInCash", share: d.share("tickets", "sam") });
    await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "refund", rowId: d.row("carbone-refund"), of: d.row("carbone") });
    await d.ok({ kind: "setNote", rowId: d.row("dinner-tacos"), note: "with the team" });
    tab = await d.view();
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const keys = (): ScreenKey[] => [
    { screen: "shell" },
    { screen: "home", period: periodAround("month", "2026-12-15") },
    { screen: "activity", query: "", rows: 150, beside: null },
    { screen: "activity", query: "?q=alex", rows: 2, beside: d.row("deposit") },
    { screen: "review", row: null },
    { screen: "review", row: d.row("nov-dinner") },
    { screen: "categories" },
    ...tab.rows.map((r): ScreenKey => ({ screen: "row", rowId: r.row.id })),
  ];

  test("V1 every row a screen holds reads as it does in your whole state, and the rows as the screens show them are the server's", () => {
    for (const key of keys()) {
      const view = screenOf(tab, key, TODAY);
      expect(view.state.ledger.rows.length, JSON.stringify(key)).toBeLessThanOrEqual(tab.state.ledger.rows.length);
      for (const row of view.state.ledger.rows) {
        expect(rowFacts(view.state, row.id), `${JSON.stringify(key)} ${row.name}`).toEqual(rowFacts(tab.state, row.id));
        expect(view.rows.find((r) => r.row.id === row.id), row.name).toEqual(tab.rows.find((r) => r.row.id === row.id));
      }
      // Every row the screen is about is there, with its sheet as the whole state gives it.
      const about = key.screen === "row" ? [key.rowId] : key.screen === "activity" ? (view.activity?.ids ?? []) : [];
      for (const id of [...about, ...reviewQueue(view).map((c) => c.rowId)]) expect(rowSheet(view.state, id), id).toEqual(rowSheet(tab.state, id));
      // W2: the picker's likely categories for each of them, worked out over the whole history, never the slice.
      for (const id of [...about, ...reviewQueue(view).map((c) => c.rowId)]) expect(view.likely[id], id).toEqual(likelyCategories(tab.state, [id])[id]);
      // What every screen counts, as the whole read has it.
      expect(reviewQueue(view)).toEqual(reviewQueue(whole(tab)));
      // Your people, categories, accounts and starting balances are always whole; the provider's own words never come.
      expect(view.state.ledger.people).toEqual(tab.state.ledger.people);
      expect(view.state.ledger.startingBalances).toEqual(tab.state.ledger.startingBalances);
      expect(view.state.categories).toEqual(tab.state.categories);
      expect(JSON.stringify(view)).not.toContain("namedAccount");
    }
  });

  test("W2 every page of Activity carries the likely categories of its rows, over the whole history", () => {
    // A page of 2, so the December has pages after it.
    const first = screenOf(tab, { screen: "activity", query: "", rows: 2, beside: null }, TODAY).activity;
    expect(first?.after).toBeTruthy();
    if (!first?.after) return;
    const more = activityMore(tab, "", first.after);
    expect(more.page?.ids.length).toBeGreaterThan(0);
    for (const id of more.page?.ids ?? []) expect(more.likely[id], id).toEqual(likelyCategories(tab.state, [id])[id]);
  });

  test("V2 a row's screen holds that row and what its numbers read, not the rest of your history", () => {
    const view = screenOf(tab, { screen: "row", rowId: d.row("tickets") }, TODAY);
    const ids = new Set(view.state.ledger.rows.map((r) => r.id));
    // The purchase, the payment linked to Alex's share, and To review's cards; never a row with nothing to do with it.
    expect(ids.has(d.row("tickets"))).toBe(true);
    expect(ids.has(d.row("venmo-alex-tickets"))).toBe(true);
    expect(ids.has(d.row("nov-whole-foods"))).toBe(false);
    expect(ids.size).toBeLessThan(tab.state.ledger.rows.length);
  });

  /** To review's drafts a person could leave: splits, paybacks (to shares, and to purchases), a refund, a type. */
  const pool = (): [RowId, Draft][] => [
    [d.row("whole-foods"), { answer: { kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("sam")] } }],
    [d.row("dinner-tacos"), { answer: { kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] }, categoryId: d.category("restaurants") }],
    [d.row("carbone"), { answer: { kind: "justMe", rowId: d.row("carbone") } }],
    [d.row("venmo-alex-150"), { answer: { kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("tickets", "alex"), amount: 3000 }] } }],
    [d.row("venmo-alex-160"), { answer: { kind: "link", paymentRowId: d.row("venmo-alex-160"), picks: [{ share: d.share("dinner-tacos", "alex") }] } }],
    [d.row("deposit"), { answer: { kind: "paidBackFor", paymentRowId: d.row("deposit"), from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 2000 }], leaveRest: true } }],
    [d.row("venmo-jordan-gift"), { answer: { kind: "paidBackFor", paymentRowId: d.row("venmo-jordan-gift"), from: { name: "Riley Fox" }, picks: [{ rowId: d.row("nov-dinner"), amount: 1000 }], leaveRest: true } }],
    [d.row("venmo-alex-40"), { answer: { kind: "refund", rowId: d.row("venmo-alex-40"), of: d.row("carbone") } }],
    [d.row("venmo-alex-100"), { answer: { kind: "notPayback", paymentRowId: d.row("venmo-alex-100") } }],
    [d.row("venmo-to-jordan"), { answer: { kind: "setType", rowId: d.row("venmo-to-jordan"), type: "Transfer" } }],
  ];

  test("V3 To review's drafts planned on a screen's slice give every list money in picks from, and who a payment pays back, as the whole state would", async () => {
    const drafts = pool();
    const moneyIn = drafts.filter(([id]) => (tab.state.ledger.rows.find((r) => r.id === id)?.amount ?? 0) > 0).map(([id]) => id);
    const saved = tab.state;
    const all = new Set(saved.ledger.rows.map((r) => r.id));
    await fc.assert(
      fc.property(fc.subarray(drafts.map((_, i) => i), { minLength: 1 }), fc.option(fc.constantFrom(...moneyIn), { nil: undefined }), (picked, except) => {
        const read: TabRead = { ...tab, drafts: picked.map((i) => ready(...drafts[i]!)) };
        for (const key of [{ screen: "review", row: null }, { screen: "row", rowId: except ?? d.row("deposit") }, { screen: "activity", query: "", rows: 5, beside: null }] as ScreenKey[]) {
          const view: TabView = screenOf(read, key, TODAY);
          const everything = whole(read);
          const planned = plannedState(view, except);
          const plannedWhole = plannedState(everything, except);
          const touched = draftedRows(view);
          // To review's money-in card: every purchase, with the other cards' drafts on top.
          expect(plannedPurchases(purchasesFor(saved), view.state, planned, touched)).toEqual(purchasesFor(plannedWhole, saved));
          // The Link sheet: as saved, a share only drafted added and marked.
          expect(purchasesWithDrafts(purchasesFor(saved), view.state, planned, touched)).toEqual(purchasesWithDrafts(purchasesFor(saved), saved, plannedWhole, all));
          // Refund of which charge: every charge, a drafted refund taking room on its own.
          expect(plannedCharges(chargeLines(saved), planned, touched)).toEqual(chargeLines(plannedWhole));
          // A person's page: the shares only drafted.
          for (const p of saved.ledger.people) {
            const onlyDraftedOf = (s: TabState, from: TabState) => (openShares(s).find((o) => o.person === p.id)?.shares ?? []).filter((x) => onlyDrafted(from, x.share));
            expect(onlyDraftedOf(planned, view.state), p.name).toEqual(onlyDraftedOf(plannedWhole, saved));
          }
          if (key.screen !== "review") continue;
          // Who a payment in To review pays back, oldest share first, as far as it goes: for whoever it's from.
          for (const id of [...new Set([...tab.toReview, ...moneyIn])]) {
            for (const person of [undefined, ...saved.ledger.people.map((p) => p.id)]) {
              expect(suggestPayback(planned.ledger, id, NEW_YORK, person), `${id} ${person}`).toEqual(suggestPayback(plannedWhole.ledger, id, NEW_YORK, person));
            }
          }
          for (const p of saved.ledger.people) expect(openSharesOf(planned.ledger, p.id, NEW_YORK)).toEqual(openSharesOf(plannedWhole.ledger, p.id, NEW_YORK));
        }
      }),
      { numRuns: 60 },
    );
  });
});

describe.skipIf(!serverUrl)("V8 a screen's slice holds the rows the bank dropped that its paybacks go through", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => (testDb = await createTestDatabase(serverUrl ?? "")));
  afterAll(async () => testDb?.drop());

  test("V8 a payback linked to a purchase the bank then dropped, and one from a payment it dropped: every slice reads them as the whole state does", async () => {
    const d = await december(testDb.db);
    // Alex's Venmo pays his share of Ticketmaster and of the tacos; then the bank drops Ticketmaster, and Sam's Venmo that paid Whole Foods.
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("tickets", "alex") }, { share: d.share("dinner-tacos", "alex") }] });
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-sam-jan2"), picks: [{ share: d.share("whole-foods", "sam"), amount: 1000 }] });
    await withUser(testDb.db, d.userId, (tx) => tx.update(s.transactions).set({ removed: true }).where(inArray(s.transactions.id, [d.row("tickets"), d.row("venmo-sam-jan2")])));
    const tab = await d.view();
    const keys: ScreenKey[] = [{ screen: "home", period: periodAround("month", "2026-12-15") }, { screen: "activity", query: "", rows: 150, beside: null }, ...tab.rows.map((r): ScreenKey => ({ screen: "row", rowId: r.row.id }))];
    for (const key of keys) {
      const view = screenOf(tab, key, TODAY);
      for (const row of view.state.ledger.rows) expect(rowFacts(view.state, row.id), `${JSON.stringify(key)} ${row.name}`).toEqual(rowFacts(tab.state, row.id));
      if (key.screen === "row") expect(rowSheet(view.state, key.rowId), key.rowId).toEqual(rowSheet(tab.state, key.rowId));
    }
    // The tacos' screen holds the Venmo, and Ticketmaster behind it: what says that part of the Venmo counts nowhere.
    const tacos = screenOf(tab, { screen: "row", rowId: d.row("dinner-tacos") }, TODAY).state.ledger.rows.map((r) => r.id);
    expect(tacos).toEqual(expect.arrayContaining([d.row("venmo-alex-150"), d.row("tickets")]));
  });
});


describe.skipIf(!serverUrl)("RU9 a screen's slice answers payee rules as your whole state does", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => (testDb = await createTestDatabase(serverUrl ?? "")));
  afterAll(async () => testDb?.drop());

  test("RU9 every row a screen holds, under payee rules, reads as it does in your whole state (a linked payment a rule leaves alone included)", async () => {
    const d = await december(testDb.db);
    await d.addNovember();
    // Alex's $70.00 Venmo pays his tickets share: a Transfer rule on Alex's Venmos leaves that one a Payback, on any slice.
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-tickets"), picks: [{ share: d.share("tickets", "alex") }] });
    const rule = (await d.ok({ kind: "makeRule", rowId: d.row("venmo-alex-150"), onlyAccount: false, sets: { type: "Transfer", category: null } })).entityId;
    await d.ok({ kind: "makeRule", rowId: d.row("whole-foods"), onlyAccount: false, sets: { type: null, category: { id: d.category("gifts") } } });
    const tab = await d.view();
    const keys: ScreenKey[] = [
      { screen: "shell" },
      { screen: "home", period: periodAround("month", "2026-12-15") },
      { screen: "activity", query: "", rows: 150, beside: null },
      { screen: "review", row: null },
      { screen: "rules" },
      { screen: "rule", id: rule },
      ...tab.rows.map((r): ScreenKey => ({ screen: "row", rowId: r.row.id })),
    ];
    for (const key of keys) {
      const view = screenOf(tab, key, TODAY);
      for (const row of view.state.ledger.rows) {
        expect(rowFacts(view.state, row.id), `${JSON.stringify(key)} ${row.name}`).toEqual(rowFacts(tab.state, row.id));
        expect(view.rows.find((r) => r.row.id === row.id), row.name).toEqual(tab.rows.find((r) => r.row.id === row.id));
      }
      expect(reviewQueue(view)).toEqual(reviewQueue(whole(tab)));
    }
    // The rule's page holds every payment it answers.
    const page = screenOf(tab, { screen: "rule", id: rule }, TODAY);
    expect(page.ruleRows?.length).toBeGreaterThan(0);
    for (const id of page.ruleRows ?? []) expect(page.rows.find((r) => r.row.id === id)?.rule?.id).toBe(rule);
    expect(page.rows.find((r) => r.row.id === d.row("venmo-alex-tickets"))?.rule ?? null).toBeNull();
  });
});
