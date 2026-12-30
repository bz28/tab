import "server-only";
import { type Db, schema as s, type UserTx, withUser } from "@tab/db";
import { and, count, eq, isNull, max, sql } from "drizzle-orm";


/** A bank login whose first pull of history is still coming in, for the quiet banner on Home and Activity. */
export interface Pulling {
  institution: string;
  /** Rows in so far. */
  rows: number;
}

/**
 * What the screens need to stay current without a reload, read as you:
 * `stamp` changes whenever anything they show could have (a row arrived,
 * changed or was dropped, a label or category changed, a sync finished, a
 * login was connected, reconnected or disconnected), and `pulling` names the
 * logins still bringing in their history. Nothing in it is secret: counts,
 * times and bank names.
 */
export interface Freshness {
  stamp: string;
  pulling: Pulling[];
}

export function freshness(db: Db, userId: string): Promise<Freshness> {
  return withUser(db, userId, (tx) => freshnessIn(tx, userId));
}

/** Rows per account (with its bank login): the current version of each row, not the ones the bank dropped. */
export function rowsPerAccount(tx: UserTx, userId: string) {
  return tx
    .select({ accountId: s.accounts.id, itemId: s.accounts.plaidItemId, rows: count() })
    .from(s.transactions)
    .innerJoin(s.accounts, eq(s.accounts.id, s.transactions.accountId))
    .where(and(eq(s.transactions.userId, userId), isNull(s.transactions.supersededById), eq(s.transactions.removed, false)))
    .groupBy(s.accounts.id, s.accounts.plaidItemId);
}

export async function freshnessIn(tx: UserTx, userId: string): Promise<Freshness> {
  const [items, perItem, [rows], [events]] = await Promise.all([
    tx
      .select({
        id: s.plaidItems.id,
        institution: s.plaidItems.institutionName,
        status: s.plaidItems.status,
        history: s.plaidItems.historyStatus,
        error: s.plaidItems.syncError,
        lastSyncedAt: s.plaidItems.lastSyncedAt,
        disconnectedAt: s.plaidItems.disconnectedAt,
      })
      .from(s.plaidItems)
      .where(eq(s.plaidItems.userId, userId))
      .orderBy(s.plaidItems.connectedAt, s.plaidItems.id),
    rowsPerAccount(tx, userId),
    // Every row Tab keeps, and how many the bank dropped: a new row, a new version or a drop moves one of these.
    tx.select({ all: count(), removed: sql<number>`count(*) filter (where ${s.transactions.removed})::int` }).from(s.transactions).where(eq(s.transactions.userId, userId)),
    tx.select({ all: count(), last: max(s.labelEvents.createdAt) }).from(s.labelEvents).where(eq(s.labelEvents.userId, userId)),
  ]);
  const stamp = JSON.stringify([
    rows?.all ?? 0,
    rows?.removed ?? 0,
    events?.all ?? 0,
    events?.last?.toISOString() ?? null,
    items.map((i) => [i.id, i.status, i.history, i.error, i.lastSyncedAt?.toISOString() ?? null, i.disconnectedAt?.toISOString() ?? null]),
  ]);
  const pulling = items
    .filter((i) => !i.disconnectedAt && i.history !== "complete")
    .map((i) => ({ institution: i.institution ?? "your bank", rows: perItem.filter((a) => a.itemId === i.id).reduce((n, a) => n + a.rows, 0) }));
  return { stamp, pulling };
}
