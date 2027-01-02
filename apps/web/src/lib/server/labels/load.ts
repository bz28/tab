import "server-only";

import { schema as s, type UserTx } from "@tab/db";
import { addDays, localDate, ME, NEW_YORK, purchaseDate, type Labels, type PayeeRule, type RowType, type Settlement, type Share, type ShareRef } from "@tab/ledger";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { withTies } from "@/lib/labels/changes";
import { accountKind } from "@/lib/server/plaid/kind";
import { readRowName } from "@/lib/row-name";
import { ADDED_PROVIDER, addedSourceRow, bankCategoryFor, categoryColors, settlementKey, sortSettlements, type Category, type CategoryColor, type Loose, type PairedOver, type SourceRow, type TabState } from "@/lib/labels/state";

/**
 * Reads one user's whole state from Postgres, as the write path and the
 * screens see it. Runs inside `withUser`, so row-level security shows only
 * that user's rows; every query also says `user_id = …` itself. The rows'
 * raw provider JSON is never selected.
 */

export const toRowType = (t: (typeof s.rowType.enumValues)[number]): RowType => (t.charAt(0).toUpperCase() + t.slice(1)) as RowType;
export const fromRowType = (t: RowType) => t.toLowerCase() as (typeof s.rowType.enumValues)[number];

const asColor = (c: string | null): CategoryColor => (categoryColors as readonly string[]).includes(c ?? "") ? (c as CategoryColor) : "gray";

/** A stored payee rule as the ledger reads it (`PayeeRule`): a person's payee has how and which way; a merchant's neither. */
function ruleFromRow(r: typeof s.payeeRules.$inferSelect): PayeeRule {
  const via = r.payeeVia === "Zelle" || r.payeeVia === "Venmo" ? r.payeeVia : null;
  const direction = r.payeeDirection === "to" || r.payeeDirection === "from" ? r.payeeDirection : null;
  return {
    id: r.id,
    payee: { name: r.payeeName, via: via && direction ? via : null, direction: via && direction ? direction : null },
    accountId: r.accountId,
    ...(r.type ? { type: toRowType(r.type) } : {}),
    ...(r.setsCategory ? { categoryId: r.categoryId } : {}),
  };
}

export async function loadState(tx: UserTx, userId: string): Promise<TabState> {
  const mine = (t: { userId: AnyPgColumn }) => eq(t.userId, userId);
  const [items, accounts, txns, categories, mappings, people, balances, labels, shares, links, onMe, pairs, cash, senderNames, rules] = await Promise.all([
    tx.select({ connectedAt: s.plaidItems.connectedAt }).from(s.plaidItems).where(mine(s.plaidItems)),
    // Each account's login's institution too: Venmo is known by it, not by its type (Plaid sends Venmo as checking).
    tx
      .select({ id: s.accounts.id, name: s.accounts.name, mask: s.accounts.mask, type: s.accounts.type, institutionId: s.plaidItems.institutionId, bank: s.plaidItems.institutionName })
      .from(s.accounts)
      .innerJoin(s.plaidItems, eq(s.plaidItems.id, s.accounts.plaidItemId))
      .where(mine(s.accounts))
      .orderBy(asc(s.accounts.createdAt), asc(s.accounts.id)),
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
        removedAt: s.transactions.removedAt,
        bankCategory: s.transactions.bankCategory,
        namedAccount: s.transactions.namedAccount,
        // Plaid's finer category words, read in the database like the logo (the raw JSON itself is never selected).
        bankDetail: sql<string | null>`${s.transactions.raw}->'personal_finance_category'->>'detailed'`,
        // One field of the bank's JSON, read in the database: the raw JSON itself is never selected.
        logoUrl: sql<string | null>`${s.transactions.raw}->>'logo_url'`,
        createdAt: s.transactions.createdAt,
        provider: s.transactions.provider,
        providerTransactionId: s.transactions.providerTransactionId,
        // A row you added: how you paid, as you typed it (what you entered is its raw JSON; only this field is read).
        how: sql<string | null>`case when ${s.transactions.provider} = 'manual' then ${s.transactions.raw}->>'how' end`,
      })
      .from(s.transactions)
      // The current version of each row. A row you added and then edited or deleted is removed: gone from everything
      // (a bank row the bank dropped stays, counted nowhere, for what still points at it).
      .where(and(mine(s.transactions), isNull(s.transactions.supersededById), sql`not (${s.transactions.provider} = 'manual' and ${s.transactions.removed})`))
      .orderBy(sql`coalesce(${s.transactions.authorizedDate}, ${s.transactions.postedDate})`, asc(s.transactions.createdAt), asc(s.transactions.id)),
    tx.select().from(s.categories).where(mine(s.categories)).orderBy(asc(s.categories.createdAt), asc(s.categories.id)),
    tx.select().from(s.bankCategoryMappings).where(mine(s.bankCategoryMappings)),
    tx.select({ id: s.people.id, name: s.people.name, venmoHandle: s.people.venmoHandle }).from(s.people).where(mine(s.people)).orderBy(asc(s.people.createdAt), asc(s.people.id)),
    tx.select().from(s.startingBalances).where(mine(s.startingBalances)).orderBy(asc(s.startingBalances.createdAt), asc(s.startingBalances.id)),
    tx.select().from(s.labels).where(mine(s.labels)),
    tx.select().from(s.shares).where(mine(s.shares)).orderBy(asc(s.shares.position), asc(s.shares.createdAt)),
    tx.select().from(s.links).where(mine(s.links)),
    tx.select().from(s.onMeMarks).where(mine(s.onMeMarks)),
    tx.select().from(s.transferPairs).where(mine(s.transferPairs)),
    tx.select().from(s.cashPayments).where(mine(s.cashPayments)).orderBy(asc(s.cashPayments.createdAt), asc(s.cashPayments.id)),
    tx.select({ name: s.personNames.name, personId: s.personNames.personId }).from(s.personNames).where(mine(s.personNames)).orderBy(asc(s.personNames.createdAt), asc(s.personNames.id)),
    tx.select().from(s.payeeRules).where(mine(s.payeeRules)).orderBy(asc(s.payeeRules.createdAt), asc(s.payeeRules.id)),
  ]);

  const bankMap: Record<string, string | null> = {};
  for (const m of mappings) bankMap[m.bankCategory] = m.categoryId;
  // Where a row you never labeled landed, kept when the bank's map moved since (`landed`): it places the row, so it's read first.
  const landed: TabState["landed"] = {};
  for (const l of labels) if (l.landedKept) landed[l.transactionId] = l.landedCategoryId;
  const firstConnect = items.map((i) => i.connectedAt.toISOString()).sort()[0];
  const startDate = firstConnect ? startDateFor(firstConnect) : "";

  // A row that needs attention (its amount isn't whole cents) has no amount Tab can count: it's out of every total.
  const counted = txns.flatMap((t) => (t.amountCents === null ? [] : [{ ...t, amountCents: t.amountCents }]));
  // A row's name, its Venmo note and who it's with are read here (row-name.ts), the one place a row is read.
  const kindOf = new Map(accounts.map((a) => [a.id, accountKind(a)]));
  const rows: SourceRow[] = counted.map((t) => {
    if (t.provider === ADDED_PROVIDER) {
      const date = t.authorizedDate ?? t.postedDate ?? localDate(t.createdAt.toISOString(), NEW_YORK);
      return addedSourceRow(t.id, { key: t.providerTransactionId, amount: t.amountCents, date, name: t.merchant ?? "", how: t.how ?? "" });
    }
    if (t.accountId === null) throw new Error("load: a bank row on no account");
    const detail = bankDetailOf(t.bankCategory, t.bankDetail);
    const kind = kindOf.get(t.accountId);
    const read = readRowName(t.merchant ?? t.counterparty ?? "Unknown", kind ?? "checking");
    const row: Omit<SourceRow, "bankCategoryId" | "beforeTab"> = {
      id: t.id,
      accountId: t.accountId,
      amount: t.amountCents,
      currency: "USD" as const,
      name: read.name,
      ...(read.note ? { venmoNote: read.note } : {}),
      ...(read.party ? { party: read.party } : {}),
      ...(read.via ? { via: read.via } : {}),
      postedDate: t.postedDate ?? t.authorizedDate ?? localDate(t.createdAt.toISOString(), NEW_YORK),
      ...(t.authorizedAt ? { authorizedAt: new Date(t.authorizedAt).toISOString() } : {}),
      ...(t.authorizedDate ? { authorizedDate: t.authorizedDate } : {}),
      pending: t.pending,
      ...(t.removed ? { removed: true } : {}),
      ...(t.removed && t.removedAt ? { removedAt: new Date(t.removedAt).toISOString() } : {}),
      bankCategory: t.bankCategory,
      ...(detail ? { bankDetail: detail } : {}),
      ...(kind ? { accountKind: kind } : {}),
      ...(t.namedAccount ? { namedAccount: t.namedAccount } : {}),
      ...(logoUrl(t.logoUrl) ? { logoUrl: logoUrl(t.logoUrl)! } : {}),
    };
    return { ...row, bankCategoryId: bankCategoryFor({ bankMap, landed }, row), beforeTab: startDate !== "" && purchaseDate(row, NEW_YORK) < startDate };
  });
  const rowIds = new Set(rows.map((r) => r.id));
  for (const id of Object.keys(landed)) if (!rowIds.has(id)) delete landed[id];

  // Shares by row, in order; and each share's (row, person) by its id, for settlements.
  const shareRef = new Map<string, ShareRef>();
  const sharesOf = new Map<string, Share[]>();
  for (const sh of shares) {
    const person = sh.personId ?? ME;
    shareRef.set(sh.id, { rowId: sh.transactionId, person });
    const share: Share = { person, amount: sh.amountCents, ...(sh.madeByTransactionId ? { madeBy: sh.madeByTransactionId } : {}) };
    sharesOf.set(sh.transactionId, [...(sharesOf.get(sh.transactionId) ?? []), share]);
  }

  const ledgerLabels: Record<string, Labels> = {};
  const reviewed: TabState["reviewed"] = {};
  const notes: TabState["notes"] = {};
  const loose: TabState["loose"] = {};
  const apart: TabState["apart"] = {};
  const pairKept: TabState["pairKept"] = {};
  const pairedOver: TabState["pairedOver"] = {};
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
    const kept = l.pairKept as { hidden?: unknown; counted?: unknown; dropped?: unknown } | null;
    if (kept && Number.isInteger(kept.hidden) && Number.isInteger(kept.counted)) {
      pairKept[l.transactionId] = { hidden: kept.hidden as number, counted: kept.counted as number, ...(kept.dropped === true ? { dropped: true } : {}) };
    }
    // Written only by the write path, as the state held it (`PairedOver`).
    const over = l.pairedOver as PairedOver | null;
    if (over && typeof over === "object" && over.written) pairedOver[l.transactionId] = over;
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
    else add({ kind: "cash", share, amount: l.amountCents, ...(l.cashPaymentId ? { cashPaymentId: l.cashPaymentId } : {}) }, l.createdAt);
  }
  for (const m of onMe) {
    const share = shareRef.get(m.shareId);
    if (share) add({ kind: "onMe", share, amount: m.amountCents }, m.createdAt);
  }

  const state: TabState = {
    startDate,
    ledger: {
      rows,
      labels: ledgerLabels,
      people: people.map((p) => ({ id: p.id, name: p.name, ...(p.venmoHandle ? { venmoHandle: p.venmoHandle } : {}) })),
      startingBalances: balances.map((b) => ({ id: b.id, person: b.personId, amount: b.amountCents, date: b.asOf })),
      settlements: sortSettlements(settlements, settledAt),
      senderNames: senderNames.map((n) => ({ name: n.name, person: n.personId })),
      rules: rules.map(ruleFromRow),
    },
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, mask: a.mask, kind: accountKind(a), bank: a.bank })),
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
    pairKept,
    pairedOver,
    landed,
    ties: {},
    loose,
    settledAt,
    cashPayments: cash.map((c) => ({ id: c.id, person: c.personId, date: c.paidOn, how: c.how, ...(c.note ? { note: c.note } : {}) })),
  };
  // Ties are derived from the rest: what the pairing rules find now.
  return withTies(state);
}

/** How many days before your first connection Tab starts: that week goes through To review like new rows ([decision](docs/decisions/2026-12-29_start_date.md)). */
export const START_WEEK_DAYS = 7;

/** Your start date: 7 days before the day (in New York) you first connected. Rows bought before it are "before Tab". */
export const startDateFor = (firstConnect: string) => addDays(localDate(firstConnect, NEW_YORK), -START_WEEK_DAYS);

/**
 * Plaid's finer words for a row, when they refine its main category
 * (FOOD_AND_DRINK_COFFEE under FOOD_AND_DRINK). None when the row's main
 * category isn't Plaid's own (the sync files Venmo's fee under BANK_FEES, F5),
 * so the finer words never pull it somewhere else.
 */
export function bankDetailOf(primary: string | null, detailed: string | null): string | null {
  return primary && detailed && detailed.startsWith(`${primary}_`) ? detailed : null;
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
