/**
 * AUDIT ONLY: a made-up two-year history at real-life size (about 3,000 payments over 6 accounts and 3 banks),
 * brought in through the real sync (FakeBank) and labeled through the real write path, into a database that's kept
 * (AUDIT_DB_URL) so the app can run on it. Then every cross-screen number is checked at that size.
 */
import { createDb, encryptToken, schema as s, withUser, type Db } from "@tab/db";
import { runMigrations } from "@tab/db/migrate";
import { check, COUNTED, countedIn, ME, NEW_YORK, openOn, rowTotals, totals } from "@tab/ledger";
import { writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, test, vi } from "vitest";

import type { Change } from "@/lib/labels/changes";
import { rowVersion } from "@/lib/labels/drafts";
import { saveDraft, confirmDrafts } from "@/lib/server/labels/drafts";
import { readTab, type TabRead } from "@/lib/server/labels/read";
import { change } from "@/lib/server/labels/write-path";
import { VENMO_INSTITUTION } from "@/lib/server/plaid/kind";
import { syncItem } from "@/lib/server/plaid/sync";
import { activityPage } from "@/lib/server/screens/activity";
import { homeView } from "@/lib/server/screens/home";
import { periodFilters } from "@/lib/tab/home";
import { periodAround, shiftPeriod, type Period } from "@/lib/tab/period";
import { filtersToQuery } from "@/lib/tab/views";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

import { allRefs } from "../../../../../packages/ledger/src/ledger";

const url = process.env.AUDIT_DB_URL;
const KEY = Buffer.from(process.env.PLAID_TOKEN_KEY_AUDIT ?? Buffer.alloc(32, 3).toString("base64"), "base64").toString("base64");

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};
const dollars = (cents: number) => Math.round(cents) / 100;

describe.skipIf(!url)("audit: two years at real size", () => {
  test(
    "seed, label and check",
    async () => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "info").mockImplementation(() => {});
      const { db, close } = createDb(url ?? "");
      await runMigrations(db);
      const r = rng(2026);
      const email = process.env.AUDIT_EMAIL ?? "demo-audit@example.com";
      const [user] = await db.insert(s.users).values({ name: "Demo", email }).onConflictDoNothing().returning({ id: s.users.id });
      const existing = user ?? (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email)))[0];
      if (!existing) throw new Error("no audit user");
      const userId = existing.id;

      // Three banks, six accounts.
      const chase = new FakeBank().account("c-chk", "Chase Checking", "0193").account("c-sap", "Chase Sapphire", "4821", "credit", "credit card").account("c-sav", "Chase Savings", "7777", "depository", "savings");
      chase.accessToken = "access-sandbox-fake-chase";
      chase.pageSize = 500;
      const citi = new FakeBank().account("i-dc", "Citi Double Cash", "5521", "credit", "credit card").account("i-chk", "Citi Checking", "3344");
      citi.accessToken = "access-sandbox-fake-citi";
      citi.pageSize = 500;
      const venmo = new FakeBank().account("v-bal", "Venmo", null);
      venmo.accessToken = "access-sandbox-fake-venmo";
      venmo.pageSize = 500;
      const items: { bank: FakeBank; id: string }[] = [];
      for (const [bank, inst, name] of [
        [chase, "ins_56", "Chase"],
        [citi, "ins_5", "Citi"],
        [venmo, VENMO_INSTITUTION, "Venmo"],
      ] as const) {
        const [item] = await withUser(db, userId, (tx) =>
          tx
            .insert(s.plaidItems)
            .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionId: inst, institutionName: name, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2025-03-10T12:00:00-04:00") })
            .returning({ id: s.plaidItems.id }),
        );
        items.push({ bank, id: item!.id });
      }
      for (const name of ["Alex", "Sam", "Jordan", "Riley", "Casey"]) await change(db, userId, "user", { kind: "createPerson", name });

      let n = 0;
      const id = () => `x-${n++}`;
      const all = days("2025-01-01", "2026-12-31");
      const MERCH: [string, string, number, number][] = [
        // name, category, min cents, max cents
        ["Whole Foods", "FOOD_AND_DRINK", 800, 14000],
        ["Los Tacos", "FOOD_AND_DRINK", 900, 6500],
        ["Joe Coffee", "FOOD_AND_DRINK", 350, 900],
        ["Uber", "TRANSPORTATION", 900, 6000],
        ["MTA", "TRANSPORTATION", 290, 3400],
        ["Amazon", "GENERAL_MERCHANDISE", 500, 25000],
        ["Target", "GENERAL_MERCHANDISE", 700, 18000],
        ["AMC", "ENTERTAINMENT", 1500, 6000],
        ["CVS", "MEDICAL", 400, 5000],
        ["Delta", "TRAVEL", 9000, 70000],
        ["Equinox", "PERSONAL_CARE", 4500, 4500],
      ];
      const pickM = () => MERCH[Math.floor(r() * MERCH.length)]!;
      const amt = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
      for (const day of all) {
        const count = Math.floor(r() * 7); // 0–6 card purchases a day
        for (let k = 0; k < count; k++) {
          const [name, category, lo, hi] = pickM();
          const card = r() < 0.6 ? "c-sap" : "i-dc";
          const bank = card === "c-sap" ? chase : citi;
          const pending = day >= "2026-12-28" && r() < 0.5;
          const authorizedDate = r() < 0.1 ? all[Math.max(0, all.indexOf(day) - 1)] : day;
          bank.add(plaidTxn({ id: id(), account: card, amount: dollars(amt(lo, hi)), name, date: day, authorizedDate, category, pending }));
        }
        const dom = Number(day.slice(8));
        // Paychecks on the 1st and 15th; rent on the 1st; a card payment on the 20th; savings on the 2nd.
        if (dom === 1 || dom === 15) chase.add(plaidTxn({ id: id(), account: "c-chk", amount: -3123.45, name: "ACME PAYROLL", date: day, category: "INCOME", detailed: "INCOME_WAGES" }));
        if (dom === 1) chase.add(plaidTxn({ id: id(), account: "c-chk", amount: 2400, name: "Rent", date: day, category: "RENT_AND_UTILITIES", detailed: "RENT_AND_UTILITIES_RENT" }));
        if (dom === 20) {
          for (const [bank, chk, card] of [
            [chase, "c-chk", "c-sap"],
            [citi, "i-chk", "i-dc"],
          ] as const) {
            const a = dollars(amt(20000, 250000));
            bank.add(plaidTxn({ id: id(), account: chk, amount: a, name: `Payment to card ending ${card === "c-sap" ? "4821" : "5521"}`, date: day, category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
            bank.add(plaidTxn({ id: id(), account: card, amount: -a, name: "Payment thank you", date: day, category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
          }
        }
        if (dom === 2) {
          const a = dollars(amt(10000, 60000));
          chase.add(plaidTxn({ id: id(), account: "c-chk", amount: a, name: "Transfer to Savings", date: day, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_SAVINGS" }));
          chase.add(plaidTxn({ id: id(), account: "c-sav", amount: -a, name: "Transfer from Checking", date: day, category: "TRANSFER_IN", detailed: "TRANSFER_IN_SAVINGS" }));
        }
        // Citi checking funded from Chase now and then.
        if (dom === 10 && r() < 0.5) {
          const a = dollars(amt(50000, 150000));
          chase.add(plaidTxn({ id: id(), account: "c-chk", amount: a, name: "Online transfer to Citi", date: day, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
          citi.add(plaidTxn({ id: id(), account: "i-chk", amount: -a, name: "Online transfer from Chase", date: day, category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
        }
        // Friends: Venmo in, Zelle in, Venmo out; refunds now and then.
        if (r() < 0.15) venmo.add(plaidTxn({ id: id(), account: "v-bal", amount: -dollars(amt(500, 9000)), name: ["Alex Chen", "Sam Park", "Jordan Lee", "Riley Kim"][Math.floor(r() * 4)]!, date: day, category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
        if (r() < 0.08) chase.add(plaidTxn({ id: id(), account: "c-chk", amount: -dollars(amt(1000, 20000)), name: `Zelle from ${["Alex Chen", "Sam Park", "Casey Wu"][Math.floor(r() * 3)]}`, date: day, category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
        if (r() < 0.08) venmo.add(plaidTxn({ id: id(), account: "v-bal", amount: dollars(amt(1000, 8000)), name: ["Alex Chen", "Sam Park", "Landlord LLC"][Math.floor(r() * 3)]!, date: day, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
        if (r() < 0.05) {
          const [name, category] = pickM();
          const onChase = r() < 0.5;
          (onChase ? chase : citi).add(plaidTxn({ id: id(), account: onChase ? "c-sap" : "i-dc", amount: -dollars(amt(300, 8000)), name: `${name} refund`, date: day, category }));
        }
        if (r() < 0.03) chase.add(plaidTxn({ id: id(), account: "c-chk", amount: 3.5, name: "ATM fee", date: day, category: "BANK_FEES" }));
      }
      for (const { id: itemId, bank } of items) {
        const res = await syncItem({ db, plaid: bank, tokenKey: KEY }, itemId);
        expect(res.status).toBe("ok");
      }
      let tab = await readTab(db, userId);
      const people = tab.state.ledger.people.map((p) => p.id);
      const pickP = () => people[Math.floor(r() * people.length)]!;
      // Labels, through the write path: splits, custom splits, refunds of charges, links, cash, on me, rows you add.
      const spend = tab.state.ledger.rows.filter((x) => x.amount < 0 && !x.removed && x.accountId && tab.state.accounts.find((a) => a.id === x.accountId)?.kind === "credit");
      const refused: Record<string, number> = {};
      const ok = async (c: Change) => {
        const res = await change(db, userId, "user", c);
        if (!res.ok) refused[`${c.kind}: ${res.error}`] = (refused[`${c.kind}: ${res.error}`] ?? 0) + 1;
        return res.ok;
      };
      const t0 = Date.now();
      let made = 0;
      for (const row of spend) {
        const roll = r();
        if (roll < 0.12) made += +(await ok({ kind: "splitEven", rowId: row.id, people: [ME, pickP()] }));
        else if (roll < 0.15) made += +(await ok({ kind: "splitEven", rowId: row.id, people: [ME, ...new Set([pickP(), pickP(), pickP()])] }));
        else if (roll < 0.17) {
          const mine = -Math.floor(Math.abs(row.amount) / 3);
          made += +(await ok({ kind: "splitCustom", rowId: row.id, shares: [{ person: ME, amount: mine }, { person: pickP(), amount: row.amount - mine }] }));
        } else if (roll < 0.18) made += +(await ok({ kind: "notMine", rowId: row.id, people: [pickP()] }));
        if (made > 420) break;
      }
      tab = await readTab(db, userId);
      // Refunds: each merchant refund against an earlier same-name charge.
      for (const ref of tab.state.ledger.rows.filter((x) => x.amount > 0 && / refund$/.test(x.name) && !x.beforeTab)) {
        const charge = tab.state.ledger.rows.find((x) => x.amount <= -ref.amount && x.name === ref.name.replace(/ refund$/, "") && x.postedDate <= ref.postedDate && tab.state.ledger.labels[x.id]?.shares.length);
        if (charge) await ok({ kind: "refund", rowId: ref.id, of: charge.id });
      }
      tab = await readTab(db, userId);
      // Links: each Venmo/Zelle in, to the sender's open shares (linkToPerson fills oldest first).
      const byName: Record<string, string> = Object.fromEntries(tab.state.ledger.people.map((p) => [p.name, p.id]));
      for (const v of tab.rows.filter((x) => x.canPayBack && x.row.amount > 0 && !x.row.beforeTab)) {
        const who = ["Alex", "Sam", "Jordan", "Riley", "Casey"].find((p) => v.row.name.includes(p));
        if (who && r() < 0.8) await ok({ kind: "linkToPerson", paymentRowId: v.row.id, person: byName[who]! });
      }
      tab = await readTab(db, userId);
      // Cash, on me, paid another way, rows you add, a starting balance.
      const refs = allRefs(tab.state.ledger).filter((x) => openOn(tab.state.ledger, x) > 0);
      for (const ref of refs.slice(0, 40)) await ok({ kind: r() < 0.5 ? "paidInCash" : "onMe", share: ref });
      for (let k = 0; k < 30; k++) await ok({ kind: "addRow", amount: -amt(500, 6000), date: all[Math.floor(r() * all.length)]!, name: `Cash ${k}`, how: "Cash" });
      tab = await readTab(db, userId);
      for (const a of tab.state.ledger.rows.filter((x) => x.added).slice(0, 15)) await ok({ kind: "splitEven", rowId: a.id, people: [ME, pickP()] });
      for (let k = 0; k < 10; k++) await ok({ kind: "paidAnotherWay", person: pickP(), amount: amt(500, 5000), date: "2026-11-15", how: "Cash" });
      await ok({ kind: "createPerson", name: "Morgan", owes: { amount: 4000, date: "2025-01-01" } });
      // Drafts saved, some confirmed.
      tab = await readTab(db, userId);
      const queue = tab.rows.filter((x) => x.toReview && x.row.amount < 0).slice(0, 30);
      for (const [k, v] of queue.entries()) {
        await saveDraft(db, userId, v.row.id, { answer: { kind: "splitEven", rowId: v.row.id, people: [ME, pickP()] } }, { version: rowVersion(tab.state, v.row.id), amount: v.row.amount });
        if (k % 2) await confirmDrafts(db, userId, [v.row.id], "confirm");
      }
      const labelMs = Date.now() - t0;
      // A pending row posts with a tip, and a posted row gets a new version, and one is removed.
      // (Left to the fuzz at small size.)

      // Checks at size.
      const t1 = Date.now();
      tab = await readTab(db, userId);
      const readMs = Date.now() - t1;
      const L = tab.state.ledger;
      const problems: string[] = [];
      const p = check(L);
      if (p.length) problems.push(`check: ${JSON.stringify(p).slice(0, 2000)}`);
      const t2 = Date.now();
      let checked = 0;
      for (let period: Period = periodAround("month", "2025-01-01"); period.from <= "2026-12-31"; period = shiftPeriod(period, 1)) {
        const home = homeView(tab, period, "2026-12-31");
        for (const counted of COUNTED) {
          const page = activityPage(tab, filtersToQuery(periodFilters(period, { counts: counted })), 50);
          checked++;
          if (page.listed[counted] !== countedIn(home.totals, counted)) problems.push(`${period.from} ${counted}: Home ${countedIn(home.totals, counted)} vs Activity ${page.listed[counted]}`);
        }
      }
      for (const year of ["2025-06-01", "2026-06-01"]) {
        const period = periodAround("year", year);
        const home = homeView(tab, period, "2026-12-31");
        const page = activityPage(tab, filtersToQuery(periodFilters(period)), 50);
        const sumMonths = page.months.reduce((a, m) => a + m.counted.yourSpend, 0);
        if (sumMonths !== home.totals.yourSpend) problems.push(`${year} months ${sumMonths} vs Home ${home.totals.yourSpend}`);
      }
      const screensMs = Date.now() - t2;
      let open = 0;
      for (const ref of allRefs(L)) open += openOn(L, ref);
      if (open !== tab.owedToYou.total) problems.push(`owed ${tab.owedToYou.total} vs open shares ${open}`);
      const all2 = totals(L, { tz: NEW_YORK });
      let ys = 0;
      for (const x of L.rows) if (!x.removed) ys += rowTotals(L, x).yourSpend;
      if (ys !== all2.yourSpend) problems.push("yourSpend by rows differs");
      const summary = {
        userId,
        email,
        rows: L.rows.length,
        live: L.rows.filter((x) => !x.removed).length,
        beforeTab: L.rows.filter((x) => x.beforeTab).length,
        labeled: Object.keys(L.labels).length,
        settlements: L.settlements.length,
        pairs: Object.keys(tab.state.pairs).length,
        ties: Object.keys(tab.ties).length,
        toReview: tab.toReview.length,
        owedToYou: tab.owedToYou.total,
        refused,
        labelMs,
        readMs,
        screensMs,
        screenChecks: checked,
        problems,
      };
      writeFileSync("/tmp/tabaudit-fuzz/seed-summary.json", JSON.stringify(summary, null, 2));
      await close();
      expect(problems).toEqual([]);
    },
    60 * 60 * 1000,
  );
});
