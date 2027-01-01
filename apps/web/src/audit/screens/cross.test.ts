import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { COUNTED, countedIn, ME, NEW_YORK, personCard, rowTotals, totals, type ShareRef } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { homeView } from "@/lib/server/screens/home";
import { activityPage, filterRows } from "@/lib/server/screens/activity";
import { peopleList, personSheet, openShares } from "@/lib/labels/sheets";
import { periodFilters } from "@/lib/tab/home";
import { filtersToQuery } from "@/lib/tab/views";
import { december, screenFrom, type December } from "@/lib/server/labels/test-helpers";
import { owedOn, openOn, refundedOn, settledBy, leftOnPayment, effectiveLabels } from "@tab/ledger";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const DEC = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;
const ALL = { kind: "custom", from: "2000-01-01", to: "2099-12-31" } as const;

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

async function invariants(d: December, label: string) {
  const tab = await d.view();
  const L = tab.state.ledger;
  const out: string[] = [];
  const eq = (name: string, a: number, b: number) => { if (a !== b) out.push(`${label}: ${name}: ${a} != ${b}`); };
  for (const period of [DEC, ALL]) {
    const home = homeView(tab, period as never, "2026-12-31");
    for (const c of COUNTED) {
      const page = activityPage(tab, filtersToQuery(periodFilters(period as never, { counts: c })).replace(/^\?/, ""), 150);
      eq(`${period.from} ${c} activity listed vs home`, page.listed[c], countedIn(home.totals, c));
      eq(`${period.from} ${c} months sum vs home`, page.months.reduce((a, m) => a + m.counted[c], 0), countedIn(home.totals, c));
    }
    eq(`${period.from} groups+other vs yourSpend`, home.groups.reduce((a, g) => a + g.yourSpend, 0) + home.other, home.totals.yourSpend);
    eq(`${period.from} totalPaid = yourSpend + paidForOthers`, home.totals.totalPaid, home.totals.yourSpend + home.totals.paidForOthers);
    const rows = filterRows(tab, { ...periodFilters(period as never, { view: "left" }), from: null, to: null });
    eq(`${period.from} not linked yet vs view=left rows`, rows.reduce((a, v) => a + (v.left ?? 0), 0), home.moneyLeft.cents);
    eq(`${period.from} not linked yet count`, rows.length, home.moneyLeft.payments);
    const pl = peopleList(tab.state);
    eq("people total vs home owed", pl.total, home.owedToYou);
  }
  for (const p of L.people) {
    const sh = personSheet(tab.state, p.id)!;
    const owedItems = sh.items.filter((i) => i.kind === "share" || i.kind === "startingBalance").reduce((a, i) => a + i.amount, 0);
    const backItems = sh.items.filter((i) => i.kind === "link" || i.kind === "cash" || i.kind === "cashPayment").reduce((a, i) => a + i.amount, 0);
    const onMeItems = sh.items.filter((i) => i.kind === "onMe").reduce((a, i) => a + i.amount, 0);
    eq(`${p.name} items owed - onMe vs paidFor`, owedItems - onMeItems, sh.card.paidFor);
    eq(`${p.name} items back vs paidBack`, backItems, sh.card.paidBack);
    const opens = openShares(tab.state).find((o) => o.person === p.id)?.shares.reduce((a, s) => a + s.open, 0) ?? 0;
    eq(`${p.name} open shares vs owesYou`, opens, sh.card.owesYou);
  }
  for (const row of L.rows.filter((x) => !x.removed)) {
    const v = screenFrom(tab, { screen: "row", rowId: row.id } as never);
    const S = v.state.ledger;
    for (const sh of effectiveLabels(L, row).shares) {
      const ref = { rowId: row.id, person: sh.person };
      eq(`slice owedOn ${row.name}`, owedOn(S, ref), owedOn(L, ref));
      eq(`slice openOn ${row.name}`, openOn(S, ref), openOn(L, ref));
      eq(`slice refundedOn ${row.name}`, refundedOn(S, ref), refundedOn(L, ref));
      eq(`slice settledBy ${row.name}`, settledBy(S, ref).paidBack + 1000 * settledBy(S, ref).onMe, settledBy(L, ref).paidBack + 1000 * settledBy(L, ref).onMe);
    }
    if (row.amount > 0) eq(`slice left ${row.name}`, leftOnPayment(S, row.id), leftOnPayment(L, row.id));
  }
  // all time: paid for others on Home vs everyone's paid for (less starting balances, less rows you added)
  const all = totals(L, { tz: NEW_YORK });
  const sb = L.startingBalances.reduce((a, b) => a + b.amount, 0);
  const added = L.rows.filter((r) => r.added && !r.removed).reduce((a, r) => a + rowTotals(L, r).paidForOthers, 0);
  const addedOwed = L.rows.filter((r) => r.added && !r.removed).flatMap((r) => (L.labels[r.id]?.shares ?? []).filter((s) => s.person !== ME).map((s) => -s.amount)).reduce((a, b) => a + b, 0);
  const onMeAdded = L.settlements.filter((s) => s.kind === "onMe" && "rowId" in s.share && L.rows.find((r) => r.id === (s.share as { rowId: string }).rowId)?.added).reduce((a, s) => a + s.amount, 0);
  eq("all-time paidForOthers vs sum paidFor - starting - added", all.paidForOthers, L.people.reduce((a, p) => a + personCard(L, p.id).paidFor, 0) - sb - (addedOwed - onMeAdded) + added);
  return out;
}

describe.skipIf(!serverUrl)("cross-screen", () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => { t = await createTestDatabase(serverUrl ?? ""); });
  afterAll(async () => { await t?.drop(); });

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    test(`random ops seed ${seed}`, async () => {
      const r = rng(seed);
      const d = await december(t.db);
      const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
      const friends = ["alex", "sam", "jordan"].map((x) => d.person(x));
      const problems: string[] = [];
      const entries: string[] = [];
      const log: string[] = [];
      for (let i = 0; i < 120; i++) {
        const st = await d.state();
        const L = st.ledger;
        const live = L.rows.filter((x) => !x.removed);
        const out = live.filter((x) => x.amount < 0);
        const inn = live.filter((x) => x.amount > 0);
        const refs: ShareRef[] = [
          ...out.flatMap((row) => (L.labels[row.id]?.shares ?? []).filter((s) => s.person !== ME).map((s) => ({ rowId: row.id, person: s.person }))),
          ...L.startingBalances.map((b) => ({ startingBalanceId: b.id })),
        ];
        const op = Math.floor(r() * 14);
        let c: unknown;
        const row = pick(out);
        switch (op) {
          case 0: case 1: c = { kind: "splitEven", rowId: row.id, people: [ME, ...friends.filter(() => r() < 0.5)] }; break;
          case 2: { const a = Math.floor(r() * -row.amount); const f = pick(friends); c = { kind: "splitCustom", rowId: row.id, shares: [{ person: ME, amount: row.amount + a }, { person: f, amount: -a }] }; break; }
          case 3: { const sh = L.labels[row.id]?.shares.find((s) => s.person !== ME); c = sh ? { kind: "removePerson", rowId: row.id, person: sh.person } : { kind: "notMine", rowId: row.id, people: [pick(friends)] }; break; }
          case 4: case 5: if (refs.length && inn.length) c = { kind: "link", paymentRowId: pick(inn).id, picks: [{ share: pick(refs), ...(r() < 0.5 ? { amount: 1 + Math.floor(r() * 3000) } : {}) }] }; break;
          case 6: if (refs.length) c = { kind: "onMe", share: pick(refs), ...(r() < 0.5 ? { amount: 1 + Math.floor(r() * 2000) } : {}) }; break;
          case 7: if (refs.length) c = { kind: "paidInCash", share: pick(refs) }; break;
          case 8: { const inr = pick(inn); c = { kind: "refund", rowId: inr.id, of: row.id }; break; }
          case 9: { const s = L.settlements.find((x) => x.kind === "link"); if (s && s.kind === "link") c = { kind: "unlink", paymentRowId: s.paymentRowId, share: s.share }; break; }
          case 10: c = { kind: "addRow", amount: -(100 + Math.floor(r() * 9000)), date: "2026-12-1" + Math.floor(r() * 9), name: "Cash thing", how: "cash" }; break;
          case 11: c = { kind: "paidAnotherWay", person: pick(friends), amount: 1 + Math.floor(r() * 3000), date: "2026-12-20", how: "cash" }; break;
          case 12: if (entries.length) { const e = entries.pop()!; await d.undo(e); log.push(`undo ${e}`); } break;
          case 13: { const inr = pick(inn); c = { kind: "setType", rowId: inr.id, type: pick(["Income", "Payback"]) }; break; }
        }
        if (c) {
          const res = await d.change(c);
          log.push(`${JSON.stringify(c).slice(0, 160)} -> ${res.ok ? "ok" : res.error}`);
          if (res.ok && res.entry) entries.push(res.entry.id);
        }
        const p = await invariants(d, `step ${i}`);
        if (p.length) { problems.push(...p, ...log.slice(-3).map((x) => `   after: ${x}`)); break; }
      }
      console.log(`seed ${seed}: ok ${log.filter((x) => x.endsWith("-> ok")).length} of ${log.length}; refusals:`, [...new Set(log.filter((x) => !x.endsWith("-> ok")).map((x) => x.split("-> ")[1]))].join(" | ")); if (problems.length) console.log(problems.join("\n"));
      expect(problems).toEqual([]);
    }, 240_000);
  }
});
