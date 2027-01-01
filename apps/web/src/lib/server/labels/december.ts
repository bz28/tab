import "server-only";

import { randomBytes } from "node:crypto";

import { encryptToken, schema as s, withUser, type Db } from "@tab/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import * as december from "@tab/fixtures";
import { ME, type Row } from "@tab/ledger";

import type { Change } from "@/lib/labels/changes";

import type { CategoryColor } from "@/lib/labels/state";
import { VENMO_INSTITUTION } from "@/lib/server/plaid/kind";

import { change, runPairing } from "./write-path";

/**
 * Loads the made-up December (packages/fixtures) into one fake user's
 * database rows, so screens, the demo and the server tests all start from
 * the same month. Rows go in as the bank would send them (provider
 * "fixture", fake raw JSON, nothing labeled); the starting balance goes
 * through the write path like any change. Returns each fixture id's new
 * database id.
 */

export interface DecemberIds {
  rows: Record<string, string>;
  people: Record<string, string>;
  categories: Record<string, string>;
  accounts: Record<string, string>;
  startingBalances: Record<string, string>;
}

/** The bank's category words for a fixture category (Plaid-style: "RESTAURANTS"). */
export const bankWords = (categoryId: string) => categoryId.toUpperCase();

const colors: CategoryColor[] = ["blue", "purple", "green", "amber", "red", "pink", "teal", "gray"];

export async function loadDecember(db: Db, userId: string): Promise<DecemberIds> {
  const ids: DecemberIds = { rows: {}, people: {}, categories: {}, accounts: {}, startingBalances: {} };
  await withUser(db, userId, async (tx) => {
    // Fake connections, one per login: the bank, and Venmo under Plaid's Venmo institution. Their tokens are fake and
    // encrypted with a throwaway key, so they can never be used.
    const login = async (venmo: boolean) => {
      const [item] = await tx
        .insert(s.plaidItems)
        .values({
          userId,
          plaidItemId: `fixture-${randomBytes(6).toString("hex")}`,
          institutionId: venmo ? VENMO_INSTITUTION : null,
          institutionName: venmo ? "Venmo" : "Chase",
          accessTokenEncrypted: encryptToken("fixture-not-a-token", randomBytes(32).toString("base64")),
          connectedAt: new Date(`${december.CONNECTED_DATE}T05:00:00Z`),
          historyStatus: "complete",
        })
        .returning({ id: s.plaidItems.id });
      if (!item) throw new Error("loadDecember: no plaid item");
      return item.id;
    };
    const bank = await login(false);
    const venmo = december.accounts.some((a) => a.kind === "venmo") ? await login(true) : bank;

    for (const a of december.accounts) {
      const plaidItemId = a.kind === "venmo" ? venmo : bank;
      const [row] = await tx
        .insert(s.accounts)
        .values({
          userId,
          plaidItemId,
          plaidAccountId: `fixture-${a.id}-${plaidItemId}`,
          name: a.name,
          mask: a.mask,
          // As Plaid sends them: Venmo comes as depository / checking, known only by its institution.
          type: a.kind === "credit" ? "credit" : "depository",
          subtype: a.kind === "credit" ? "credit card" : "checking",
          currency: "USD",
        })
        .returning({ id: s.accounts.id });
      if (row) ids.accounts[a.id] = row.id;
    }

    // An account made by sign-up already has Tab's starting categories and where the bank's words land: December
    // uses a category you have by that name, adds only the ones you don't, and never maps over a mapping of yours.
    const yours = await tx.select({ id: s.categories.id, name: s.categories.name }).from(s.categories).where(and(eq(s.categories.userId, userId), isNull(s.categories.mergedIntoId)));
    for (const [i, c] of december.categories.entries()) {
      const had = yours.find((y) => y.name.toLowerCase() === c.name.toLowerCase());
      const [row] = had
        ? [had]
        : await tx
            .insert(s.categories)
            .values({ userId, name: c.name, color: colors[i % colors.length] ?? "gray" })
            .returning({ id: s.categories.id });
      if (!row) continue;
      ids.categories[c.id] = row.id;
      await tx
        .insert(s.bankCategoryMappings)
        .values({ userId, bankCategory: bankWords(c.id), categoryId: row.id })
        .onConflictDoNothing({ target: [s.bankCategoryMappings.userId, s.bankCategoryMappings.bankCategory] });
    }

    for (const p of december.people) {
      const [row] = await tx.insert(s.people).values({ userId, name: p.name, venmoHandle: december.venmoHandles[p.id] ?? null }).returning({ id: s.people.id });
      if (row) ids.people[p.id] = row.id;
    }

  });
  await addRows(db, userId, ids, december.rows);

  for (const b of december.startingBalances) {
    const person = ids.people[b.person];
    const result = await change(db, userId, "user", { kind: "setStartingBalance", person, amount: b.amount, date: b.date });
    if (!result.ok || !result.entry) throw new Error(`loadDecember: starting balance refused: ${result.ok ? "no change" : result.error}`);
    ids.startingBalances[b.id] = result.entry.patches[0]?.slot.k === "startingBalance" ? result.entry.patches[0].slot.id : "";
  }
  return ids;
}

/**
 * Puts fixture rows in for a December user as the bank would send them
 * (provider "fixture", fake raw JSON with the bank's finer words, nothing
 * labeled), into the accounts `loadDecember` made, and records their new ids.
 * Tests add rows of their own this way (`beforeTabRows`).
 */
export async function addRows(db: Db, userId: string, ids: DecemberIds, rows: readonly Row[]): Promise<void> {
  await withUser(db, userId, async (tx) => {
    for (const r of rows) {
      const accountId = r.accountId === null ? undefined : ids.accounts[r.accountId];
      if (!accountId) throw new Error(`addRows: no account ${r.accountId ?? "(a row you added: add it through the write path)"}`);
      const [row] = await tx
        .insert(s.transactions)
        .values({
          userId,
          accountId,
          provider: "fixture",
          providerTransactionId: r.id,
          amountCents: r.amount,
          currency: r.currency,
          authorizedDate: r.authorizedDate ?? null,
          authorizedAt: r.authorizedAt ?? null,
          postedDate: r.postedDate,
          pending: r.pending,
          merchant: r.name,
          bankCategory: r.bankCategory ?? (r.bankCategoryId ? bankWords(r.bankCategoryId) : null),
          namedAccount: r.namedAccount ?? null,
          // The bank's finer words live in the raw row, where Plaid puts them.
          raw: { fixture: true, name: r.name, ...(r.bankDetail ? { personal_finance_category: { detailed: r.bankDetail } } : {}) },
        })
        .returning({ id: s.transactions.id });
      if (row) ids.rows[r.id] = row.id;
    }
  });
}

/**
 * A few rows already split, linked, refunded and paired, through the write
 * path (so each has history): what the demo and the screen tests start from.
 */
export async function labelDecember(db: Db, userId: string, ids: DecemberIds): Promise<void> {
  const row = (id: string) => ids.rows[id] ?? "";
  const person = (id: string) => ids.people[id] ?? "";
  const share = (rowId: string, p: string) => ({ rowId: row(rowId), person: person(p) });
  const changes: Change[] = [
    { kind: "splitCustom", rowId: row("tickets"), shares: [{ person: ME, amount: -6000 }, { person: person("alex"), amount: -7000 }, { person: person("sam"), amount: -7000 }] },
    { kind: "link", paymentRowId: row("venmo-alex-tickets"), picks: [{ share: share("tickets", "alex") }] },
    { kind: "splitEven", rowId: row("dinner-tacos"), people: [ME, person("alex")] },
    { kind: "splitEven", rowId: row("carbone"), people: [ME, person("sam")] },
    { kind: "refund", rowId: row("carbone-refund"), of: row("carbone") },
    { kind: "splitEven", rowId: row("lilia-pending"), people: [ME, person("jordan")] },
    // Both pending bar tabs were split with Sam before the bank dropped them: which one became the $36 row is yours to pick (E4).
    { kind: "splitEven", rowId: row("bar-tab-a"), people: [ME, person("sam")] },
    { kind: "splitEven", rowId: row("bar-tab-b"), people: [ME, person("sam")] },
    { kind: "notPayback", paymentRowId: row("venmo-jordan-gift") },
    { kind: "review", rowId: row("whole-foods") },
  ];
  // Transfer pairing, as the sync runs it: the sushi Venmo, the card payment and the Venmo transfer pair; the two $32 Venmos are a tie to pick.
  await runPairing(db, userId);
  for (const c of changes) {
    const result = await change(db, userId, "user", c);
    if (!result.ok) throw new Error(`labelDecember: ${c.kind} refused: ${result.error}`);
  }
  // The pending bar tabs were labeled while the bank still showed them; now it drops them, as its next sync would.
  await bankDrops(db, userId, ids);
}

/**
 * Marks the rows the bank later dropped (`removed` in the fixture) as removed,
 * the one change a stored row may take. `loadDecember` puts every row in as the
 * bank first sent it, so labels can go on a pending row before it's dropped.
 */
export async function bankDrops(db: Db, userId: string, ids: DecemberIds): Promise<void> {
  const dropped = december.rows.flatMap((r) => (r.removed && ids.rows[r.id] ? [ids.rows[r.id] as string] : []));
  if (dropped.length === 0) return;
  await withUser(db, userId, (tx) => tx.update(s.transactions).set({ removed: true, removedAt: sql`coalesce(${s.transactions.removedAt}, now())` }).where(inArray(s.transactions.id, dropped)));
}
