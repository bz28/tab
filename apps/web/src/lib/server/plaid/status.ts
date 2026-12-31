import "server-only";
import { type Db, schema as s, type UserTx, withUser } from "@tab/db";
import { and, count, eq, isNull, max, sql } from "drizzle-orm";

import { loginState } from "@/lib/plaid/login-state";
import { todayIn } from "@/lib/dates";

/** A bank login whose first pull of history is still coming in, for the quiet banner on Home and Activity. */
export interface Pulling {
  institution: string;
  /** Rows in so far. */
  rows: number;
}

/** A bank login whose last sync failed, for Home's and Activity's banner: what's wrong is on Accounts. */
export interface Trouble {
  institution: string;
  /** signInAgain: Reconnect; failed: `retrying` if Tab tries again on its own, else it can't sync again. */
  kind: "signInAgain" | "failed";
  retrying: boolean;
}

/**
 * What the screens need to stay current without a reload, read as you:
 * `stamp` changes whenever anything they show could have (a row arrived,
 * changed or was dropped, a label or category changed, a sync finished, a
 * login was connected, reconnected or disconnected, or the day turned in New
 * York, which moves what today is on every screen), and `pulling` names the
 * logins still bringing in their history, and `trouble` the ones whose last
 * sync failed (each login's state from login-state.ts, as Accounts shows it).
 * Nothing in it is secret: counts, times, bank names and the kind of trouble.
 */
export interface Freshness {
  stamp: string;
  pulling: Pulling[];
  trouble: Trouble[];
}

export function freshness(db: Db, userId: string, now: Date = new Date()): Promise<Freshness> {
  return withUser(db, userId, (tx) => freshnessIn(tx, userId, now));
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

export async function freshnessIn(tx: UserTx, userId: string, now: Date = new Date()): Promise<Freshness> {
  const [items, perItem, [rows], [events]] = await Promise.all([
    tx
      .select({
        id: s.plaidItems.id,
        institution: s.plaidItems.institutionName,
        historyStatus: s.plaidItems.historyStatus,
        syncError: s.plaidItems.syncError,
        syncErrorAt: s.plaidItems.syncErrorAt,
        syncingSince: s.plaidItems.syncingSince,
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
    // The day in New York: when it turns, every screen's "this year", "This week" and today move with it.
    todayIn(now),
    rows?.all ?? 0,
    rows?.removed ?? 0,
    events?.all ?? 0,
    events?.last?.toISOString() ?? null,
    items.map((i) => [i.id, i.historyStatus, i.syncError, ...[i.syncErrorAt, i.syncingSince, i.lastSyncedAt, i.disconnectedAt].map((t) => t?.toISOString() ?? null)]),
  ]);
  const logins = items.map((i) => ({ ...i, institution: i.institution ?? "your bank", state: loginState(i, now) }));
  const pulling = logins
    .filter((i) => i.state.kind === "pulling")
    .map((i) => ({ institution: i.institution, rows: perItem.filter((a) => a.itemId === i.id).reduce((n, a) => n + a.rows, 0) }));
  const trouble = logins.flatMap(({ institution, state }): Trouble[] =>
    state.kind === "signInAgain" ? [{ institution, kind: "signInAgain", retrying: false }] : state.kind === "failed" ? [{ institution, kind: "failed", retrying: state.retrying }] : [],
  );
  return { stamp, pulling, trouble };
}
