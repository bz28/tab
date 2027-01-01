/**
 * AUDIT ONLY (not for the repo): random sequences of every kind of change through the real write path and the real
 * sync (FakeBank) against Postgres, checking the ledger's rules and cross-screen agreement after every step.
 */
import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, COUNTED, countedIn, leftOnPayment, ME, NEW_YORK, openOn, rowTotals, totals, type Cents, type ShareRef } from "@tab/ledger";
import { allRefs, refKey } from "../../../../../packages/ledger/src/ledger";
import { eq } from "drizzle-orm";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { rowVersion } from "@/lib/labels/drafts";
import type { Change } from "@/lib/labels/changes";
import { confirmDrafts, saveDraft, undoSave } from "@/lib/server/labels/drafts";
import { readTab, type TabRead } from "@/lib/server/labels/read";
import { change, runPairing, undo } from "@/lib/server/labels/write-path";
import { activityPage } from "@/lib/server/screens/activity";
import { homeView } from "@/lib/server/screens/home";
import { type SyncDeps, syncItem } from "@/lib/server/plaid/sync";
import { periodFilters } from "@/lib/tab/home";
import { periodAround, type Period } from "@/lib/tab/period";
import { filtersToQuery } from "@/lib/tab/views";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64");
const CARD = "acct-card";
const CHECKING = "acct-checking";
const SAVINGS = "acct-savings";
const RUNS = Number(process.env.FUZZ_RUNS ?? 20);
const STEPS = Number(process.env.FUZZ_STEPS ?? 40);
const SEED = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : undefined;

type Txn = Parameters<typeof plaidTxn>[0];
const MERCHANTS: [string, string][] = [
  ["Los Tacos", "FOOD_AND_DRINK"],
  ["Whole Foods", "FOOD_AND_DRINK"],
  ["Uber", "TRANSPORTATION"],
  ["Amazon", "GENERAL_MERCHANDISE"],
  ["Con Edison", "RENT_AND_UTILITIES"],
  ["Delta", "TRAVEL"],
];
const DAYS = (() => {
  const out: string[] = [];
  for (const d of ["2025-01-02", "2025-01-15", "2025-03-09", "2025-11-02", "2025-12-31", "2026-01-01", "2026-06-30", "2026-07-01", "2026-12-24", "2026-12-31"]) out.push(d);
  return out;
})();

interface Op {
  k: number;
  a: number;
  b: number;
  c: number;
  amt: number;
}
const opArb = fc.record({ k: fc.nat(40), a: fc.nat(1000), b: fc.nat(1000), c: fc.nat(1000), amt: fc.integer({ min: 1, max: 50_000 }) });

/** Every reason a step failed the audit. */
const problems: string[] = [];
const tally = new Map<string, number>();

function canon(tab: TabRead) {
  const st = tab.state;
  const sorted = <T>(xs: T[]) => xs.map((x) => JSON.stringify(x)).sort();
  return JSON.stringify({
    labels: Object.fromEntries(Object.entries(st.ledger.labels).sort(([a], [b]) => (a < b ? -1 : 1))),
    settlements: sorted(st.ledger.settlements),
    pairs: st.pairs,
    balances: sorted(st.ledger.startingBalances),
    people: sorted(st.ledger.people.map((p) => ({ id: p.id, name: p.name }))),
    cash: sorted(st.cashPayments),
    rows: sorted(st.ledger.rows.map((r) => ({ id: r.id, amount: r.amount, removed: !!r.removed, added: r.added ?? null, date: r.postedDate, name: r.name }))),
  });
}

/** The invariants every state must hold. Returns what's broken, in words. */
function invariants(tab: TabRead, where: string): string[] {
  const out: string[] = [];
  const L = tab.state.ledger;
  const p = check(L);
  if (p.length) out.push(`${where}: check() ${JSON.stringify(p).slice(0, 600)}`);
  // Every settlement belongs to a share that still exists (else it shrinks "$X left" without crediting anyone).
  const refs = new Set(allRefs(L).map(refKey));
  for (const st of L.settlements) if (!refs.has(refKey(st.share))) out.push(`${where}: orphan ${st.kind} settlement on ${refKey(st.share)} (${st.amount})`);
  // A payment never has a negative "$X left".
  for (const r of L.rows) if (!r.removed && r.amount > 0 && leftOnPayment(L, r.id) < 0) out.push(`${where}: negative left on ${r.name}`);
  // Pairs: the hidden half counts nowhere; a row is in one pair at most; neither side is a removed row.
  const counted = Object.values(tab.state.pairs);
  for (const [h, c] of Object.entries(tab.state.pairs)) {
    const hr = L.rows.find((r) => r.id === h);
    const cr = L.rows.find((r) => r.id === c);
    if (!hr || !cr) out.push(`${where}: pair to a missing row ${h}->${c}`);
    else {
      if (process.env.FUZZ_PAIR_REMOVED && (hr.removed || cr.removed)) out.push(`${where}: pair holds a removed row (${hr.name} ${hr.removed ? "hidden removed" : ""} / ${cr.name} ${cr.removed ? "counted removed" : ""})`);
      const t = rowTotals(L, hr);
      if (t.totalPaid || t.yourSpend || t.paidForOthers || t.income) out.push(`${where}: hidden half of a pair counts: ${hr.name} ${JSON.stringify(t)}`);
    }
    if (counted.filter((x) => x === c).length > 1) out.push(`${where}: ${c} counted by two pairs`);
    if (counted.includes(h)) out.push(`${where}: ${h} both hidden and counted`);
  }
  // Totals: all time = sum of months; total paid = your spend + paid for others.
  const all = totals(L, { tz: NEW_YORK });
  if (all.totalPaid !== all.yourSpend + all.paidForOthers) out.push(`${where}: totalPaid != yourSpend + paidForOthers`);
  const months = new Set(tab.rows.map((r) => r.row.postedDate.slice(0, 7)));
  let sumMonths = 0;
  for (const r of L.rows) if (!r.removed) sumMonths += rowTotals(L, r).yourSpend;
  if (sumMonths !== all.yourSpend) out.push(`${where}: rows' yourSpend ${sumMonths} != totals ${all.yourSpend}`);
  // Home vs Activity, for every month with rows (and the year).
  const periods: Period[] = [...new Set(tab.rows.map((r) => r.row.postedDate))].map((d) => periodAround("month", d));
  periods.push(periodAround("year", "2026-06-01"), periodAround("year", "2025-06-01"));
  const seen = new Set<string>();
  for (const period of periods) {
    if (seen.has(period.from + period.kind)) continue;
    seen.add(period.from + period.kind);
    const home = homeView(tab, period, "2026-12-31");
    for (const counted of COUNTED) {
      const page = activityPage(tab, filtersToQuery(periodFilters(period, { counts: counted })), 50);
      if (page.listed[counted] !== countedIn(home.totals, counted)) out.push(`${where}: ${period.kind} ${period.from} ${counted}: Home ${countedIn(home.totals, counted)} vs Activity ${page.listed[counted]}`);
      const monthsSum = page.months.reduce((a, m) => a + m.counted[counted], 0);
      if (monthsSum !== page.listed[counted]) out.push(`${where}: ${period.from} ${counted}: month headers ${monthsSum} vs list ${page.listed[counted]}`);
    }
    // The unfiltered period list: what its header says your spend is, vs Home.
    const plain = activityPage(tab, filtersToQuery(periodFilters(period)), 50);
    if (plain.listed.yourSpend !== home.totals.yourSpend) out.push(`${where}: ${period.from} plain Activity yourSpend ${plain.listed.yourSpend} vs Home ${home.totals.yourSpend}`);
    const bar = home.groups.reduce((a, g) => a + g.yourSpend, 0) + home.other;
    if (bar !== home.totals.yourSpend) out.push(`${where}: ${period.from} category bar ${bar} vs yourSpend ${home.totals.yourSpend}`);
  }
  void months;
  // Owed to you: Home's = People cards' = sum of open shares.
  const cards = tab.personCards.reduce((a, c) => a + c.owesYou, 0);
  let open = 0;
  for (const ref of allRefs(L)) open += openOn(L, ref);
  if (cards !== tab.owedToYou.total) out.push(`${where}: person cards ${cards} vs owed ${tab.owedToYou.total}`);
  if (open !== tab.owedToYou.total) out.push(`${where}: open shares ${open} vs owed ${tab.owedToYou.total}`);
  return out;
}

describe.skipIf(!serverUrl)("audit: random changes through the write path and sync", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterAll(async () => {
    await drop?.();
  });

  test(
    "every step keeps the rules and the screens agree",
    async () => {
      let run = 0;
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: Math.floor(STEPS / 2), maxLength: STEPS }), async (ops) => {
          run++;
          const bank = new FakeBank()
            .account(CARD, "Chase Sapphire", "4821", "credit", "credit card")
            .account(CHECKING, "Chase Checking", "0193")
            .account(SAVINGS, "Chase Savings", "7777", "depository", "savings");
          const deps: SyncDeps = { db, plaid: bank, tokenKey: KEY };
          const [user] = await db.insert(s.users).values({ name: "Demo", email: `fuzz-${crypto.randomUUID()}@example.com` }).returning();
          const userId = user!.id;
          const [item] = await withUser(db, userId, (tx) =>
            tx.insert(s.plaidItems).values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2025-01-08T12:00:00-05:00") }).returning({ id: s.plaidItems.id }),
          );
          for (const name of ["Alex", "Sam", "Jordan"]) await change(db, userId, "user", { kind: "createPerson", name });
          // What the bank has now, by Plaid id.
          const bankNow = new Map<string, Txn>();
          let n = 0;
          const put = (t: Txn) => {
            bankNow.set(t.id, t);
            bank.add(plaidTxn(t));
          };
          // A starting history: purchases on both sides of the start date, a refund, a Zelle in, a card payment.
          for (let i = 0; i < 8; i++) {
            const [name, category] = MERCHANTS[i % MERCHANTS.length]!;
            put({ id: `t-${n++}`, account: CARD, amount: [12.34, 86.4, 33.33, 100, 7.01, 250.5, 19.99, 45][i]!, name, date: DAYS[i % DAYS.length]!, category });
          }
          put({ id: `t-${n++}`, account: CHECKING, amount: -60, name: "Zelle from Alex Chen", date: "2026-07-01", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" });
          put({ id: `t-${n++}`, account: CARD, amount: -20, name: "Whole Foods refund", date: "2026-07-01", category: "FOOD_AND_DRINK" });
          put({ id: `t-${n++}`, account: CHECKING, amount: 150, name: "Payment to Chase card ending 4821", date: "2026-06-30", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
          put({ id: `t-${n++}`, account: CARD, amount: -150, name: "Payment thank you", date: "2026-06-30", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
          put({ id: `t-${n++}`, account: CARD, amount: 40, name: "Lilia", date: "2026-12-30", category: "FOOD_AND_DRINK", pending: true });
          const sync = async () => {
            const r = await syncItem(deps, item!.id);
            if (r.status !== "ok") problems.push(`run ${run}: sync ${JSON.stringify(r)}`);
          };
          await sync();
          let tab = await readTab(db, userId);
          const bad0 = invariants(tab, `run ${run} start`);
          if (bad0.length) problems.push(...bad0);
          const entries: string[] = [];
          const kinds = new Map<string, string>();
          const log: string[] = [];
          const people = () => tab.state.ledger.people.map((p) => p.id);
          const live = () => tab.state.ledger.rows.filter((r) => !r.removed);
          const pick = <T>(xs: readonly T[], i: number): T | undefined => (xs.length ? xs[i % xs.length] : undefined);
          const rawSnapshot = async () =>
            JSON.stringify(
              (await withUser(db, userId, (tx) => tx.select({ id: s.transactions.id, a: s.transactions.amountCents, raw: s.transactions.raw, rm: s.transactions.removed }).from(s.transactions).where(eq(s.transactions.provider, "plaid")))).sort((x, y) =>
                x.id < y.id ? -1 : 1,
              ),
            );
          for (const [i, op] of ops.entries()) {
            const rows = live();
            const spend = rows.filter((r) => r.amount < 0);
            const moneyIn = rows.filter((r) => r.amount > 0);
            const row = pick(rows, op.a);
            const out = pick(spend, op.a);
            const inn = pick(moneyIn, op.b);
            const person = pick(people(), op.b)!;
            const other = pick(people(), op.c)!;
            const refsNow = allRefs(tab.state.ledger);
            const ref: ShareRef | undefined = pick(refsNow, op.c);
            const kind = op.k;
            let c: Change | null = null;
            let special: null | (() => Promise<string>) = null;
            switch (kind) {
              case 0:
              case 1:
                if (out) c = { kind: "splitEven", rowId: out.id, people: [ME, ...new Set([person, other])] };
                break;
              case 2:
                if (out) {
                  const mine = -Math.floor(Math.abs(out.amount) * ((op.c % 100) / 100));
                  c = { kind: "splitCustom", rowId: out.id, shares: [{ person: ME, amount: mine }, { person, amount: out.amount - mine }] };
                }
                break;
              case 3:
                if (out) {
                  const sh = tab.state.ledger.labels[out.id]?.shares ?? [];
                  const who = pick(sh, op.c)?.person;
                  if (who) c = { kind: "removePerson", rowId: out.id, person: who };
                }
                break;
              case 4:
                if (out) c = { kind: "addPerson", rowId: out.id, person };
                break;
              case 5:
              case 6:
                if (inn && ref) c = { kind: "link", paymentRowId: inn.id, picks: [{ share: ref, ...(op.amt % 3 === 0 ? { amount: op.amt % 5000 } : {}) }] };
                break;
              case 7:
                if (inn) c = { kind: "linkToPerson", paymentRowId: inn.id, person };
                break;
              case 8: {
                const links = tab.state.ledger.settlements.filter((x) => x.kind === "link");
                const l = pick(links, op.a);
                if (l && l.kind === "link") c = { kind: "unlink", paymentRowId: l.paymentRowId, share: l.share };
                break;
              }
              case 9:
                if (ref) c = { kind: "paidInCash", share: ref, ...(op.amt % 2 ? { amount: op.amt % 3000 } : {}) };
                break;
              case 10:
                if (ref) c = { kind: "onMe", share: ref, ...(op.amt % 2 ? { amount: op.amt % 3000 } : {}) };
                break;
              case 11:
                if (ref) c = { kind: "unsettle", settlement: op.a % 2 ? "cash" : "onMe", share: ref };
                break;
              case 12:
                if (inn && out) c = { kind: "refund", rowId: inn.id, of: out.id };
                break;
              case 13:
                if (row) c = { kind: "setType", rowId: row.id, type: (["Spending", "Income", "Transfer", "Payback", "Refund"] as const)[op.c % 5]!, ...(op.b % 2 ? { unpair: true } : {}) };
                break;
              case 14:
                if (inn) c = { kind: "setRestIsIncome", paymentRowId: inn.id, restIsIncome: op.c % 2 === 0 };
                break;
              case 15: {
                const pr = Object.keys(tab.state.pairs);
                const h = pick(pr, op.a);
                if (h) c = { kind: "unpair", hiddenRowId: h };
                break;
              }
              case 16:
                if (out && inn) c = { kind: "pairTransfer", hiddenRowId: out.id, countedRowId: inn.id };
                break;
              case 17:
                c = { kind: "addRow", amount: op.c % 2 ? -op.amt : op.amt, date: pick(DAYS, op.b)!, name: `Cash thing ${i}`, how: "Cash" };
                break;
              case 18: {
                const added = rows.filter((r) => r.added);
                const a = pick(added, op.a);
                if (a) c = { kind: "editRow", rowId: a.id, amount: a.amount < 0 ? -op.amt : op.amt, date: pick(DAYS, op.c)!, name: a.name, how: "Cash" };
                break;
              }
              case 19: {
                const a = pick(rows.filter((r) => r.added), op.a);
                if (a) c = { kind: "deleteRow", rowId: a.id };
                break;
              }
              case 20:
                c = { kind: "paidAnotherWay", person, amount: op.amt % 8000 || 1, date: "2026-12-20", how: "Cash" };
                break;
              case 21: {
                const cp = pick(tab.state.cashPayments, op.a);
                if (cp) c = { kind: "removeCashPayment", id: cp.id };
                break;
              }
              case 22:
                if (inn && out) c = { kind: "paidBackFor", paymentRowId: inn.id, from: { person }, picks: [{ rowId: out.id, amount: op.amt % 4000 || 1 }] as never, leaveRest: op.c % 2 === 0 };
                break;
              case 23:
                c = { kind: "setStartingBalance", person, amount: op.amt, date: "2025-01-01" };
                break;
              case 24:
              case 25: {
                // Undo a recent entry (or any past one).
                const id = kind === 24 ? entries.at(-1) : pick(entries, op.a);
                if (id) special = async () => {
                  log.push(`(undoing ${kinds.get(id)})`);
                  const r = await undo(db, userId, "user", id);
                  return r.ok ? `undo ok of ${kinds.get(id)}` : `undo refused: ${r.error}`;
                };
                break;
              }
              case 26: {
                // A new purchase arrives, sometimes pending.
                const [name, category] = pick(MERCHANTS, op.a)!;
                special = async () => {
                  put({ id: `t-${n++}`, account: CARD, amount: (op.amt % 30000) / 100 + 0.01, name, date: pick(DAYS, op.b)!, category, pending: op.c % 3 === 0 });
                  await sync();
                  return "new row";
                };
                break;
              }
              case 27: {
                // A pending row posts (maybe with a tip).
                const pend = [...bankNow.values()].filter((t) => t.pending);
                const t = pick(pend, op.a);
                if (t)
                  special = async () => {
                    bank.remove(t.id);
                    bankNow.delete(t.id);
                    put({ ...t, id: `t-${n++}`, pending: false, pendingId: t.id, amount: op.c % 2 ? t.amount : Math.round((t.amount * 1.2) * 100) / 100 });
                    await sync();
                    return `posted ${t.name}`;
                  };
                break;
              }
              case 28: {
                // The bank sends a new version of a row (a new amount, or a new name).
                const posted = [...bankNow.values()].filter((t) => !t.pending);
                const t = pick(posted, op.a);
                if (t)
                  special = async () => {
                    const next = { ...t, ...(op.c % 2 ? { amount: Math.round(t.amount * (0.5 + (op.b % 100) / 100) * 100) / 100 || t.amount } : { name: `${t.name} *` }) };
                    bankNow.set(t.id, next);
                    bank.modify(plaidTxn(next));
                    await sync();
                    return `modified ${t.name}`;
                  };
                break;
              }
              case 29: {
                const t = pick([...bankNow.values()], op.a);
                if (t)
                  special = async () => {
                    bankNow.delete(t.id);
                    bank.remove(t.id);
                    await sync();
                    return `removed ${t.name}`;
                  };
                break;
              }
              case 30:
                special = async () => {
                  const amt = (op.amt % 50000) / 100 + 1;
                  const date = pick(DAYS, op.b)!;
                  put({ id: `t-${n++}`, account: CHECKING, amount: amt, name: "Payment to Chase card ending 4821", date, category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
                  put({ id: `t-${n++}`, account: CARD, amount: -amt, name: "Payment thank you", date, category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
                  await sync();
                  return "card payment";
                };
                break;
              case 31:
                special = async () => {
                  put({ id: `t-${n++}`, account: CHECKING, amount: -((op.amt % 20000) / 100 + 0.01), name: ["Zelle from Alex Chen", "Zelle from Sam Park", "Venmo cashout"][op.b % 3]!, date: pick(DAYS, op.c)!, category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" });
                  await sync();
                  return "money in";
                };
                break;
              case 32:
                special = async () => {
                  const [name, category] = pick(MERCHANTS, op.a)!;
                  put({ id: `t-${n++}`, account: CARD, amount: -((op.amt % 5000) / 100 + 0.01), name: `${name} refund`, date: pick(DAYS, op.c)!, category });
                  await sync();
                  return "merchant refund";
                };
                break;
              case 33: {
                // A draft saved in To review, then confirmed; sometimes Save's Undo.
                const r = pick(tab.rows.filter((v) => v.toReview && v.row.amount < 0), op.a);
                if (r)
                  special = async () => {
                    const draft = { answer: { kind: "splitEven", rowId: r.row.id, people: [ME, person] } };
                    const saved = await saveDraft(db, userId, r.row.id, draft, { version: rowVersion(tab.state, r.row.id), amount: r.row.amount });
                    if (!saved.ok) return `draft refused ${saved.error}`;
                    const run2 = await confirmDrafts(db, userId, [r.row.id], "confirm");
                    if (op.c % 2 && run2.entries.length) {
                      const u = await undoSave(db, userId, run2.entries.map((e) => e.id), [{ rowId: r.row.id, draft }]);
                      return `draft confirmed then undone ${u.ok}`;
                    }
                    for (const e of run2.entries) entries.push(e.id);
                    return `draft confirmed ${run2.confirmed.length}`;
                  };
                break;
              }
              case 34:
                special = async () => {
                  const r = await runPairing(db, userId);
                  return `pairing ${r.paired.length}/${r.unpaired.length}`;
                };
                break;
              case 35:
                if (row) c = { kind: "pickTie", rowId: row.id, pick: pick(rows, op.b)?.id ?? null };
                break;
              case 36:
                if (inn) c = { kind: "notPayback", paymentRowId: inn.id };
                break;
              case 37:
                // Savings moves: out of checking, into savings.
                special = async () => {
                  const amt = (op.amt % 90000) / 100 + 1;
                  const date = pick(DAYS, op.b)!;
                  put({ id: `t-${n++}`, account: CHECKING, amount: amt, name: "Transfer to savings", date, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_SAVINGS" });
                  put({ id: `t-${n++}`, account: SAVINGS, amount: -amt, name: "Transfer from checking", date, category: "TRANSFER_IN", detailed: "TRANSFER_IN_SAVINGS" });
                  await sync();
                  return "savings move";
                };
                break;
              default:
                if (out) c = { kind: "justMe", rowId: out.id };
            }
            if (!c && !special) continue;
            const before = canon(tab);
            const rawBefore = await rawSnapshot();
            let what: string;
            if (c) {
              let r: Awaited<ReturnType<typeof change>>;
              try {
                r = await change(db, userId, "user", c);
              } catch (e) {
                problems.push(`run ${run} step ${i}: ${c.kind} threw ${String(e).slice(0, 300)}\n    change: ${JSON.stringify(c)}\n    log: ${log.slice(-10).join(" | ")}`);
                tab = await readTab(db, userId);
                continue;
              }
              what = `${c.kind} ${r.ok ? "ok" : `refused (${r.error})`}`;
              if (r.ok && r.entry) { entries.push(r.entry.id); kinds.set(r.entry.id, `${c.kind} ${JSON.stringify(c).slice(0, 200)}`); }
              tab = await readTab(db, userId);
              if (!r.ok && canon(tab) !== before) problems.push(`run ${run} step ${i}: refused ${c.kind} still changed state`);
              // Rule 1: a user change never edits a bank row.
              if ((await rawSnapshot()) !== rawBefore) problems.push(`run ${run} step ${i}: ${c.kind} changed a bank row`);
              // Undo of it puts everything back exactly.
              if (r.ok && r.entry && op.amt % 4 === 0) {
                const u = await undo(db, userId, "user", r.entry.id);
                const afterUndo = await readTab(db, userId);
                if (!u.ok) problems.push(`run ${run} step ${i}: undo of ${c.kind} refused: ${u.error}`);
                else if (canon(afterUndo) !== before) problems.push(`run ${run} step ${i}: undo of ${c.kind} didn't put it back: ${diffCanon(before, canon(afterUndo))}`);
                else what += " +undone";
                tab = afterUndo;
              }
            } else {
              try {
                what = await special!();
              } catch (e) {
                problems.push(`run ${run} step ${i}: special op ${kind} threw ${String(e).slice(0, 200)} ${String((e as { cause?: unknown }).cause ?? "").slice(0, 200)}\n    log: ${log.slice(-10).join(" | ")}`);
                tab = await readTab(db, userId);
                continue;
              }
              tab = await readTab(db, userId);
            }
            log.push(`${i}: ${what}`);
            { const key = what.replace(/\(.*\)/, "").replace(/\d+/g, "N").slice(0, 60); tally.set(key, (tally.get(key) ?? 0) + 1); }
            const bad = invariants(tab, `run ${run} step ${i} (${what})`);
            if (bad.length) {
              problems.push(...bad.map((b) => `${b}\n    log: ${log.slice(-8).join(" | ")}`));
            }
            // Pairing is idempotent.
            if (kind === 34 || kind === 30) {
              const again = await runPairing(db, userId);
              if (again.paired.length || again.unpaired.length) problems.push(`run ${run} step ${i}: pairing not idempotent (${again.paired.length}/${again.unpaired.length})`);
              tab = await readTab(db, userId);
            }
          }
          return true;
        }),
        { numRuns: RUNS, ...(SEED !== undefined ? { seed: SEED } : {}), endOnFailure: true },
      );
      // Group the problems by their first words, so one cause reads once.
      const grouped = new Map<string, string[]>();
      for (const p of problems) {
        const key = p.replace(/^run \d+ (step \d+ )?(\([^)]*\) )?/, "").replace(/\n[\s\S]*/, "").replace(/[0-9a-f-]{36}/g, "<id>").replace(/-?\d+/g, "N").slice(0, 120);
        grouped.set(key, [...(grouped.get(key) ?? []), p]);
      }
      const report = [...grouped].map(([k, ps]) => `## ${ps.length}x ${k}\n${ps.slice(0, 3).join("\n")}`).join("\n\n");
      await import("node:fs").then((fs) => fs.writeFileSync(process.env.FUZZ_OUT ?? "/tmp/tabaudit-fuzz/report.md", (report || "none") + "\n\n# ops\n" + [...tally].sort().map(([k, v]) => `${v} ${k}`).join("\n")));
      expect(problems, report.slice(0, 4000)).toEqual([]);
    },
    60 * 60 * 1000,
  );
});

function diffCanon(a: string, b: string): string {
  const x = JSON.parse(a) as Record<string, unknown>;
  const y = JSON.parse(b) as Record<string, unknown>;
  return Object.keys(x)
    .filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]))
    .map((k) => `${k}: ${JSON.stringify(x[k]).slice(0, 300)} → ${JSON.stringify(y[k]).slice(0, 300)}`)
    .join("; ");
}

export type { Cents, Op };
