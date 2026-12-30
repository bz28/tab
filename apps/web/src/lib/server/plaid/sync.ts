import "server-only";
import { type Db, decryptToken, schema as s, type UserTx, withUser } from "@tab/db";
import { and, eq, inArray, isNotNull, isNull, type SQLWrapper, sql } from "drizzle-orm";

import { ensureDefaultCategories } from "@/lib/server/labels/defaults";
import { runPairingIn } from "@/lib/server/labels/write-path";
import { LOGIN_REQUIRED, MUTATION_DURING_PAGINATION, type PlaidApi, PlaidApiError, type PlaidTransaction, type SyncPage } from "./api";
import { type CarryLabels, carryLabels } from "./carry";
import { ensureFeesMapping, FEES, isVenmoFee } from "./fees";
import { sameJson } from "./json";
import { VENMO_INSTITUTION } from "./kind";
import { log } from "./log";
import { accountFromPlaid, rowDay, rowFromPlaid } from "./map";
import { matchPending, type MatchRow } from "./pending-match";

export interface SyncDeps {
  db: Db;
  plaid: PlaidApi;
  /** PLAID_TOKEN_KEY. */
  tokenKey: string;
  carry?: CarryLabels;
}

export type SyncResult =
  | { status: "ok"; added: number; modified: number; removed: number; unchanged: number; carried: number; paired: number }
  | { status: "login_required" | "disconnected" };

const RESTARTS = 3;

/**
 * Brings one Plaid item up to date (the "How bank data gets in" path in
 * docs/architecture.md). The owner connection only reads the item and its
 * token; every write happens as the item's user (withUser), in one transaction
 * with the new cursor, so a crash mid-way leaves nothing half-done and the
 * next run starts from the same place. Running it twice changes nothing (E1).
 */
export async function syncItem(deps: SyncDeps, itemId: string): Promise<SyncResult> {
  const [item] = await deps.db
    .select({ id: s.plaidItems.id, userId: s.plaidItems.userId, institutionId: s.plaidItems.institutionId, token: s.plaidItems.accessTokenEncrypted, cursor: s.plaidItems.syncCursor })
    .from(s.plaidItems)
    .where(eq(s.plaidItems.id, itemId));
  if (!item) throw new Error("syncItem: no such item");
  if (!item.token) return { status: "disconnected" };
  const accessToken = decryptToken(item.token, deps.tokenKey);

  let pages: SyncPage[];
  try {
    pages = await pullPages(deps.plaid, accessToken, item.cursor);
  } catch (error) {
    if (error instanceof PlaidApiError && error.code === LOGIN_REQUIRED) {
      await withUser(deps.db, item.userId, (tx) => tx.update(s.plaidItems).set({ status: "login_required" }).where(eq(s.plaidItems.id, item.id)));
      log("sync.login_required", { item: item.id });
      return { status: "login_required" };
    }
    return failed(deps, item, error);
  }

  let result;
  try {
    result = await withUser(deps.db, item.userId, async (tx) => {
      const counts = await applyPages(tx, deps.carry ?? carryLabels, item, pages);
      // Then transfer pairing (rule 5), in the same transaction: the new rows and their pairs land together.
      const pairing = await runPairingIn(tx, item.userId);
      return { ...counts, paired: pairing.paired.length };
    });
  } catch (error) {
    // Plaid answered but saving failed (it all rolled back): it didn't finish either.
    return failed(deps, item, error);
  }
  log("sync.done", { item: item.id, ...result });
  return { status: "ok", ...result };
}

/**
 * A sync that didn't finish, whether Plaid refused or saving failed: the
 * Accounts screen says so and offers Retry (L2). Kept as Plaid's error code
 * (UNKNOWN for anything else), never a message. Rethrows.
 */
async function failed(deps: SyncDeps, item: { id: string; userId: string }, error: unknown): Promise<never> {
  const code = error instanceof PlaidApiError ? error.code : "UNKNOWN";
  await withUser(deps.db, item.userId, (tx) => tx.update(s.plaidItems).set({ syncError: code }).where(eq(s.plaidItems.id, item.id))).catch(() => undefined);
  log("sync.failed", { item: item.id, code });
  throw error;
}

/** Every page of the update, until has_more is false (E8). If the update changes while paging, start over from the first cursor, as Plaid asks. */
async function pullPages(plaid: PlaidApi, accessToken: string, cursor: string | null): Promise<SyncPage[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const pages: SyncPage[] = [];
      let next = cursor;
      do {
        const page = await plaid.syncTransactions(accessToken, next);
        pages.push(page);
        next = page.next_cursor;
      } while (pages.at(-1)?.has_more);
      return pages;
    } catch (error) {
      if (!(error instanceof PlaidApiError && error.code === MUTATION_DURING_PAGINATION) || attempt >= RESTARTS) throw error;
    }
  }
}

type Current = typeof s.transactions.$inferSelect;

async function applyPages(tx: UserTx, carry: CarryLabels, item: { id: string; userId: string; institutionId: string | null }, pages: SyncPage[]) {
  const counts = { added: 0, modified: 0, removed: 0, unchanged: 0, carried: 0 };
  const accountIds = await saveAccounts(tx, item, pages.flatMap((p) => p.accounts));
  /** The current version of each of these rows Tab already has, by Plaid's id. */
  const currentOf = async (providerIds: string[]) => {
    const found = providerIds.length
      ? await tx
          .select()
          .from(s.transactions)
          .where(and(eq(s.transactions.provider, "plaid"), inArray(s.transactions.providerTransactionId, providerIds), isNull(s.transactions.supersededById)))
      : [];
    return new Map(found.map((r) => [r.providerTransactionId, r]));
  };
  // Tab's starting categories, once per user, before the rows arrive in them (people who signed up before they existed get them here).
  await ensureDefaultCategories(tx, item.userId);
  const venmo = item.institutionId === VENMO_INSTITUTION;
  // Map fees first, so this sync's own fee rows arrive with the mapping in place (rows already here keep theirs).
  if (venmo && pages.some((p) => [...p.added, ...p.modified].some(isVenmoFee))) await ensureFeesMapping(tx, item.userId);
  const values = (t: PlaidTransaction, version: number) => {
    const accountId = accountIds.get(t.account_id);
    if (!accountId) throw new Error("sync: a row for an account Plaid didn't list");
    const row = rowFromPlaid(t);
    // F5: Venmo's instant transfer fee is a fee, whatever Plaid's category says (its raw JSON keeps Plaid's).
    if (venmo && isVenmoFee(t)) row.bankCategory = FEES;
    return { userId: item.userId, accountId, version, ...row };
  };

  const move = async (fromRowId: string, toRowId: string) => {
    if (!(await hasLabels(tx, fromRowId))) return;
    if (await carry(tx, { userId: item.userId, fromRowId, toRowId })) counts.carried++;
  };

  const newPosted: Current[] = [];
  for (const page of pages) {
    const changed = [...page.added, ...page.modified];
    const current = await currentOf([...page.removed.map((r) => r.transaction_id), ...changed.map((t) => t.transaction_id)]);

    // Removals first, so a pending row the bank swapped out is already marked when its posted row arrives.
    const gone = page.removed.flatMap(({ transaction_id }) => {
      const old = current.get(transaction_id);
      return old && !old.removed ? [old.id] : [];
    });
    if (gone.length) await tx.update(s.transactions).set({ removed: true }).where(inArray(s.transactions.id, gone));
    counts.removed += gone.length;

    // A row Tab hasn't seen is version 1; a changed one is the next version, the old one kept underneath (E7).
    const fresh = new Map<string, PlaidTransaction>();
    for (const t of changed) {
      const old = current.get(t.transaction_id);
      if (!old) {
        fresh.set(t.transaction_id, t);
      } else if (sameJson(old.raw, t)) {
        counts.unchanged++;
      } else {
        const [next] = await tx.insert(s.transactions).values(values(t, old.version + 1)).returning();
        if (!next) throw new Error("sync: insert returned nothing");
        // Labels move while both versions are current (the write path sees only current rows); then the old one steps down.
        await move(old.id, next.id);
        await tx.update(s.transactions).set({ supersededById: next.id }).where(eq(s.transactions.id, old.id));
        current.set(t.transaction_id, next);
        counts.modified++;
      }
    }
    if (fresh.size) {
      const inserted = await tx.insert(s.transactions).values([...fresh.values()].map((t) => values(t, 1))).returning();
      counts.added += inserted.length;
      newPosted.push(...inserted.filter((r) => !r.pending));
    }
  }

  // Pending → posted. The bank names the pending row (E2), or the fixed rule finds the one match (E3); ties wait for you (E4).
  const byRule: Current[] = [];
  for (const posted of newPosted) {
    if (!posted.pendingTransactionId) {
      byRule.push(posted);
      continue;
    }
    const pending = (await currentOf([posted.pendingTransactionId])).get(posted.pendingTransactionId);
    if (pending?.pending) await move(pending.id, posted.id);
  }
  if (byRule.length > 0) {
    const pool = await strandedPending(tx, [...new Set(byRule.map((r) => r.accountId))]);
    const { paired } = matchPending(matchRows(pool), matchRows(byRule));
    for (const [postedId, pendingId] of paired) await move(pendingId, postedId);
  }

  const cursor = pages.at(-1)?.next_cursor;
  await tx
    .update(s.plaidItems)
    .set({ ...(cursor ? { syncCursor: cursor } : {}), lastSyncedAt: new Date(), status: "ok", syncError: null, historyStatus: historyOf(pages.at(-1)?.update_status) })
    .where(eq(s.plaidItems.id, item.id));
  return counts;
}

/**
 * Plaid's word for how far the first pull has got, in Tab's. "Not ready" is
 * normal for the first minutes after connecting, never an error: Plaid pings
 * when rows are ready (SYNC_UPDATES_AVAILABLE, for the first weeks and then for all of it). A sync where
 * Plaid doesn't say (or says it doesn't know) has nothing left to wait for.
 */
export function historyOf(status: string | undefined): "pulling" | "recent" | "complete" {
  if (status === "NOT_READY") return "pulling";
  if (status === "INITIAL_UPDATE_COMPLETE") return "recent";
  return "complete";
}

async function saveAccounts(tx: UserTx, item: { id: string; userId: string }, accounts: SyncPage["accounts"]) {
  const seen = new Map(accounts.map((a) => [a.account_id, a]));
  if (seen.size > 0) {
    await tx
      .insert(s.accounts)
      .values([...seen.values()].map((a) => ({ userId: item.userId, plaidItemId: item.id, ...accountFromPlaid(a) })))
      .onConflictDoNothing({ target: [s.accounts.userId, s.accounts.plaidAccountId] });
  }
  const rows = await tx.select({ id: s.accounts.id, plaidAccountId: s.accounts.plaidAccountId }).from(s.accounts).where(eq(s.accounts.plaidItemId, item.id));
  return new Map(rows.map((r) => [r.plaidAccountId, r.id]));
}

/**
 * Whether anything you decided mentions row `id`: its label, shares or note,
 * links from it, a refund of it, a transfer pair it's in, or rows kept apart
 * from it (kept on both rows, so its own labels row says so). A labels row the
 * write path emptied (labels that moved away leave it, all nulls) doesn't count. Only then is
 * there anything to carry (the write path's carryOver would find nothing
 * else), so the sync skips a full load for every untouched row.
 */
export const labeled = (id: SQLWrapper | string) => sql`(exists (select 1 from labels l where l.transaction_id = ${id}
    and (l.type is not null or l.category_id is not null or l.note is not null or l.reviewed or l.loose is not null or l.apart is not null))
  or exists (select 1 from labels r where r.refund_of_transaction_id = ${id})
  or exists (select 1 from shares sh where sh.transaction_id = ${id})
  or exists (select 1 from links k where k.incoming_transaction_id = ${id})
  or exists (select 1 from transfer_pairs tp where tp.counted_transaction_id = ${id} or tp.hidden_transaction_id = ${id}))`;

async function hasLabels(tx: UserTx, rowId: string): Promise<boolean> {
  const [found] = await tx.execute<{ any: boolean }>(sql`select ${labeled(rowId)} as any`);
  return found?.any === true;
}

/** The columns the pending rule reads: never the provider's raw JSON. */
export const matchColumns = {
  id: s.transactions.id,
  accountId: s.transactions.accountId,
  merchant: s.transactions.merchant,
  authorizedDate: s.transactions.authorizedDate,
  postedDate: s.transactions.postedDate,
  amountCents: s.transactions.amountCents,
};

/** Pending rows the bank swapped out whose labels haven't moved to a posted row yet: what the rule can match (on these accounts, or all of yours). */
export function strandedPending(tx: UserTx, accountIds?: string[]) {
  return tx
    .select(matchColumns)
    .from(s.transactions)
    .where(
      and(
        accountIds ? inArray(s.transactions.accountId, accountIds) : undefined,
        eq(s.transactions.pending, true),
        eq(s.transactions.removed, true),
        isNull(s.transactions.supersededById),
        isNotNull(s.transactions.amountCents),
        labeled(s.transactions.id),
      ),
    );
}

/** Rows for the pending rule; a row that needs attention has no amount and never matches. */
export const matchRows = (rows: Pick<Current, keyof typeof matchColumns>[]): MatchRow[] =>
  rows.flatMap((r) =>
    r.amountCents === null
      ? []
      : [{ id: r.id, accountId: r.accountId, merchant: r.merchant, day: rowDay({ authorized_date: r.authorizedDate, date: r.postedDate ?? "" }), amountCents: r.amountCents }],
  );
