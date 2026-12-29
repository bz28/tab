import "server-only";

import { schema as s, type UserTx } from "@tab/db";
import { localDate, ME, NEW_YORK, type Account, type Labels, type RowType, type Settlement, type ShareRef } from "@tab/ledger";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { withTies } from "@/lib/labels/changes";
import { categoryColors, settlementKey, sortSettlements, type Category, type CategoryColor, type Loose, type SourceRow, type TabState } from "@/lib/labels/state";

/**
 * Reads one user's whole state from Postgres, as the write path and the
 * screens see it. Runs inside `withUser`, so row-level security shows only
 * that user's rows; every query also says `user_id = …` itself. The rows'
 * raw provider JSON is never selected.
 */

export const toRowType = (t: (typeof s.rowType.enumValues)[number]): RowType => (t.charAt(0).toUpperCase() + t.slice(1)) as RowType;
export const fromRowType = (t: RowType) => t.toLowerCase() as (typeof s.rowType.enumValues)[number];

const asColor = (c: string | null): CategoryColor => (categoryColors as readonly string[]).includes(c ?? "") ? (c as CategoryColor) : "gray";

function accountKind(a: { type: string; subtype: string | null }): Account["kind"] {
  if (a.type === "credit") return "credit";
  return a.subtype === "venmo" ? "venmo" : "checking";
}

export async function loadState(tx: UserTx, userId: string): Promise<TabState> {
  const mine = (t: { userId: AnyPgColumn }) => eq(t.userId, userId);
  const [items, accounts, txns, categories, mappings, people, balances, labels, shares, links, onMe, pairs] = await Promise.all([
    tx.select({ connectedAt: s.plaidItems.connectedAt }).from(s.plaidItems).where(mine(s.plaidItems)),
    tx.select({ id: s.accounts.id, name: s.accounts.name, mask: s.accounts.mask, type: s.accounts.type, subtype: s.accounts.subtype }).from(s.accounts).where(mine(s.accounts)).orderBy(asc(s.accounts.createdAt), asc(s.accounts.id)),
    tx
      .select({
        id: s.transactions.id,
        accountId: s.transactions.accountId,
        amountCents: s.transactions.amountCents,
        merchant: s.transactions.merchant,
        counterparty: s.transactions.counterparty,
        postedDate: s.transactions.postedDate,
        authorizedDate: s.transactions.authorizedDate,
        authorizedAt: s.transactions.authorizedAt,
        pending: s.transactions.pending,
        removed: s.transactions.removed,
        bankCategory: s.transactions.bankCategory,
        namedAccount: s.transactions.namedAccount,
        beforeTab: s.transactions.beforeTab,
        // One field of the bank's JSON, read in the database: the raw JSON itself is never selected.
        logoUrl: sql<string | null>`${s.transactions.raw}->>'logo_url'`,
        createdAt: s.transactions.createdAt,
      })
      .from(s.transactions)
      .where(and(mine(s.transactions), isNull(s.transactions.supersededById)))
      .orderBy(sql`coalesce(${s.transactions.authorizedDate}, ${s.transactions.postedDate})`, asc(s.transactions.createdAt), asc(s.transactions.id)),
    tx.select().from(s.categories).where(mine(s.categories)).orderBy(asc(s.categories.createdAt), asc(s.categories.id)),
    tx.select().from(s.bankCategoryMappings).where(mine(s.bankCategoryMappings)),
    tx.select({ id: s.people.id, name: s.people.name }).from(s.people).where(mine(s.people)).orderBy(asc(s.people.createdAt), asc(s.people.id)),
    tx.select().from(s.startingBalances).where(mine(s.startingBalances)).orderBy(asc(s.startingBalances.createdAt), asc(s.startingBalances.id)),
    tx.select().from(s.labels).where(mine(s.labels)),
    tx.select().from(s.shares).where(mine(s.shares)).orderBy(asc(s.shares.position), asc(s.shares.createdAt)),
    tx.select().from(s.links).where(mine(s.links)),
    tx.select().from(s.onMeMarks).where(mine(s.onMeMarks)),
    tx.select().from(s.transferPairs).where(mine(s.transferPairs)),
  ]);

  const bankMap: Record<string, string | null> = {};
  for (const m of mappings) bankMap[m.bankCategory] = m.categoryId;

  // A row that needs attention (its amount isn't whole cents) has no amount Tab can count: it's out of every total.
  const counted = txns.flatMap((t) => (t.amountCents === null ? [] : [{ ...t, amountCents: t.amountCents }]));
  const rows: SourceRow[] = counted.map((t) => ({
    id: t.id,
    accountId: t.accountId,
    amount: t.amountCents,
    currency: "USD",
    name: t.merchant ?? t.counterparty ?? "Unknown",
    postedDate: t.postedDate ?? t.authorizedDate ?? localDate(t.createdAt.toISOString(), NEW_YORK),
    ...(t.authorizedAt ? { authorizedAt: new Date(t.authorizedAt).toISOString() } : {}),
    ...(t.authorizedDate ? { authorizedDate: t.authorizedDate } : {}),
    pending: t.pending,
    ...(t.removed ? { removed: true } : {}),
    bankCategoryId: t.bankCategory ? (bankMap[t.bankCategory] ?? null) : null,
    bankCategory: t.bankCategory,
    ...(t.namedAccount ? { namedAccount: t.namedAccount } : {}),
    beforeTab: t.beforeTab,
    ...(logoUrl(t.logoUrl) ? { logoUrl: logoUrl(t.logoUrl)! } : {}),
  }));
  const rowIds = new Set(rows.map((r) => r.id));

  // Shares by row, in order; and each share's (row, person) by its id, for settlements.
  const shareRef = new Map<string, ShareRef>();
  const sharesOf = new Map<string, { person: string; amount: number }[]>();
  for (const sh of shares) {
    const person = sh.personId ?? ME;
    shareRef.set(sh.id, { rowId: sh.transactionId, person });
    sharesOf.set(sh.transactionId, [...(sharesOf.get(sh.transactionId) ?? []), { person, amount: sh.amountCents }]);
  }

  const ledgerLabels: Record<string, Labels> = {};
  const reviewed: TabState["reviewed"] = {};
  const notes: TabState["notes"] = {};
  const loose: TabState["loose"] = {};
  const apart: TabState["apart"] = {};
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  for (const l of labels) {
    if (!rowIds.has(l.transactionId)) continue;
    if (l.type) {
      ledgerLabels[l.transactionId] = {
        type: toRowType(l.type),
        categoryId: l.categoryId,
        mode: l.splitMode === "custom" ? "custom" : "even",
        shares: sharesOf.get(l.transactionId) ?? [],
        ...(l.refundOfTransactionId ? { refundOf: l.refundOfTransactionId } : {}),
        ...(l.restIsIncome ? { restIsIncome: true } : {}),
        ...(l.toConfirm ? { toConfirm: true } : {}),
      };
    }
    if (l.reviewed) reviewed[l.transactionId] = true;
    if (l.note) notes[l.transactionId] = l.note;
    if (Array.isArray(l.loose) && l.loose.length > 0) loose[l.transactionId] = l.loose as Loose[];
    if (ids(l.apart).length > 0) apart[l.transactionId] = ids(l.apart);
  }

  const settlements: Settlement[] = [];
  const settledAt: Record<string, string> = {};
  const add = (s: Settlement, at: Date) => {
    settlements.push(s);
    settledAt[settlementKey(s)] = at.toISOString();
  };
  const refOf = (shareId: string | null, startingBalanceId: string | null): ShareRef | undefined =>
    startingBalanceId ? { startingBalanceId } : shareId ? shareRef.get(shareId) : undefined;
  for (const l of links) {
    const share = refOf(l.shareId, l.startingBalanceId);
    if (!share) continue;
    if (l.incomingTransactionId) add({ kind: "link", paymentRowId: l.incomingTransactionId, share, amount: l.amountCents }, l.createdAt);
    else add({ kind: "cash", share, amount: l.amountCents }, l.createdAt);
  }
  for (const m of onMe) {
    const share = shareRef.get(m.shareId);
    if (share) add({ kind: "onMe", share, amount: m.amountCents }, m.createdAt);
  }

  const firstConnect = items.map((i) => i.connectedAt.toISOString()).sort()[0];
  const state: TabState = {
    startDate: firstConnect ? localDate(firstConnect, NEW_YORK) : "",
    ledger: {
      rows,
      labels: ledgerLabels,
      people: people.map((p) => ({ id: p.id, name: p.name })),
      startingBalances: balances.map((b) => ({ id: b.id, person: b.personId, amount: b.amountCents, date: b.asOf })),
      settlements: sortSettlements(settlements, settledAt),
    },
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, mask: a.mask, kind: accountKind(a) })),
    categories: categories.map(
      (c): Category => ({
        id: c.id,
        name: c.name,
        parentId: c.parentId,
        color: asColor(c.color),
        archived: c.archived,
        ...(c.mergedIntoId ? { mergedInto: c.mergedIntoId } : {}),
      }),
    ),
    bankMap,
    reviewed,
    notes,
    pairs: Object.fromEntries(pairs.map((p) => [p.hiddenTransactionId, p.countedTransactionId])),
    apart,
    ties: {},
    loose,
    settledAt,
  };
  // Ties are derived from the rest: what the pairing rules find now.
  return withTies(state);
}

/** A logo the screens may load: an https address, nothing else (no data:, no http:, no javascript:). */
export function logoUrl(value: string | null): string | null {
  if (!value || value.length > 2048) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}
