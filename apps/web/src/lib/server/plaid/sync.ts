import "server-only";
import { type Db, decryptToken, schema as s, type UserTx, withUser } from "@tab/db";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { backToAsIs, ensureDefaultCategories, unmapArchived } from "@/lib/server/labels/defaults";
import { lockUser, runPairingIn } from "@/lib/server/labels/write-path";
import { errorKind, TOKEN_UNREADABLE, UNKNOWN } from "@/lib/plaid/login-state";
import { MUTATION_DURING_PAGINATION, type PlaidApi, PlaidApiError, type PlaidTransaction, type SyncPage } from "./api";
import { carryLabels, labeled } from "./carry";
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
  const stored = item.token;
  // Accounts says "Checking now…" meanwhile; the sync's end clears it, whichever way it ends.
  await withUser(deps.db, item.userId, (tx) => tx.update(s.plaidItems).set({ syncingSince: new Date() }).where(eq(s.plaidItems.id, item.id)));

  let pages: SyncPage[];
  try {
    pages = await pullPages(deps.plaid, readAccessToken(stored, deps.tokenKey), item.cursor);
  } catch (error) {
    const code = await failed(deps, item, error);
    if (errorKind(code) === "needsYou") return { status: "login_required" };
    throw error;
  }

  let result;
  try {
    result = await withUser(deps.db, item.userId, async (tx) => {
      // One writer per user: two of your logins syncing at once (the daily sync runs several) take turns, never deadlock.
      await lockUser(tx, item.userId);
      const counts = await applyPages(tx, item, pages);
      // Then transfer pairing (rule 5), in the same transaction: the new rows and their pairs land together.
      const pairing = await runPairingIn(tx, item.userId);
      return { ...counts, paired: pairing.paired.length };
    });
  } catch (error) {
    // Plaid answered but saving failed (it all rolled back): it didn't finish either.
    await failed(deps, item, error);
    throw error;
  }
  log("sync.done", { item: item.id, ...result });
  return { status: "ok", ...result };
}

/** Tab couldn't decrypt a login's stored access token (a changed PLAID_TOKEN_KEY, or a damaged value): no retry will help. */
export class TokenUnreadableError extends Error {
  constructor() {
    super("The stored Plaid token can't be read");
    this.name = "TokenUnreadableError";
  }
}

/** A login's access token, decrypted; a TokenUnreadableError (never the value or why) if it can't be. */
export function readAccessToken(stored: string, tokenKey: string): string {
  try {
    return decryptToken(stored, tokenKey);
  } catch {
    throw new TokenUnreadableError();
  }
}

/**
 * A sync that didn't finish, whatever stopped it (Plaid refused, the token
 * can't be read, saving failed): kept on the login as its code and when, so
 * Accounts and Home show it until a later sync works. Returns the code.
 */
async function failed(deps: SyncDeps, item: { id: string; userId: string }, error: unknown): Promise<string> {
  const code = syncErrorCode(error);
  await recordSyncError(deps, item, code);
  log(errorKind(code) === "needsYou" ? "sync.login_required" : "sync.failed", { item: item.id, code });
  return code;
}

/**
 * Keeps what's wrong with a login: the code and when (the latest try), and the
 * sync no longer running. A disconnected login keeps nothing: the error went with it.
 * A failure to save this is logged, never thrown over the sync's own error.
 */
export async function recordSyncError(deps: SyncDeps, item: { id: string; userId: string }, code: string, at = new Date()): Promise<void> {
  await withUser(deps.db, item.userId, (tx) =>
    tx
      .update(s.plaidItems)
      .set({ syncError: code, syncErrorAt: at, syncingSince: null })
      .where(and(eq(s.plaidItems.id, item.id), isNull(s.plaidItems.disconnectedAt))),
  ).catch(() => log("sync.error_not_kept", { item: item.id, code }));
}

/** What a failed sync keeps as its sync_error: Plaid's error code, Tab's own for a token it can't read, or UNKNOWN for anything else (never a message). */
export const syncErrorCode = (error: unknown) => (error instanceof PlaidApiError ? error.code : error instanceof TokenUnreadableError ? TOKEN_UNREADABLE : UNKNOWN);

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

/**
 * Writes the pages: removals, new rows and new versions, a page at a time, in
 * batches (a few queries a page, however many rows it holds); at the end of
 * each page, labels move to each new version (E7) in one batch through the
 * write path, while both versions are current (the write path sees only
 * current rows), and the old versions step down in one update. Then labels
 * move from pending rows to their posted ones (E2, E3), in one more batch.
 * However many rows changed, that's a few queries a page, and your state is
 * loaded only for a batch that has labels to move.
 */
async function applyPages(tx: UserTx, item: { id: string; userId: string; institutionId: string | null }, pages: SyncPage[]) {
  const counts = { added: 0, modified: 0, removed: 0, unchanged: 0, carried: 0 };
  const accountIds = await saveAccounts(tx, item, pages.flatMap((p) => p.accounts));
  /** The current version of each row Tab has, by Plaid's id: read from the database once per id, then kept as this sync writes new versions. */
  const latest = new Map<string, Current>();
  const currentOf = async (providerIds: string[]) => {
    const wanted = [...new Set(providerIds)].filter((id) => !latest.has(id));
    if (wanted.length > 0) {
      const found = await tx
        .select()
        .from(s.transactions)
        .where(and(eq(s.transactions.provider, "plaid"), inArray(s.transactions.providerTransactionId, wanted), isNull(s.transactions.supersededById)));
      for (const r of found) latest.set(r.providerTransactionId, r);
    }
  };
  // Tab's starting categories, once per user, before the rows arrive in them (people who signed up before they existed get them here).
  await ensureDefaultCategories(tx, item.userId);
  // New rows never land in an archived category: a map from before that rule moves to No category first.
  await unmapArchived(tx, item.userId);
  // Labels an older remap wrote on rows you never labeled come off (their category stays), so their type is the bank's again.
  await backToAsIs(tx, item.userId);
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

  const newPosted: Current[] = [];
  for (const page of pages) {
    /** This page's old versions and the version that replaces each, in order: labels move along each, then the old one steps down. */
    const steppedDown: { id: string; by: string }[] = [];
    const changed = [...page.added, ...page.modified];
    await currentOf([...page.removed.map((r) => r.transaction_id), ...changed.map((t) => t.transaction_id)]);

    // Removals first, so a pending row the bank swapped out is already marked when its posted row arrives.
    const gone = page.removed.flatMap(({ transaction_id }) => {
      const old = latest.get(transaction_id);
      return old && !old.removed ? [old] : [];
    });
    // When the bank dropped each one is kept with it: a pair you made on a pending row it dropped waits 7 days from then (D15).
    if (gone.length) await tx.update(s.transactions).set({ removed: true, removedAt: sql`coalesce(${s.transactions.removedAt}, now())` }).where(inArray(s.transactions.id, gone.map((r) => r.id)));
    for (const old of gone) latest.set(old.providerTransactionId, { ...old, removed: true });
    counts.removed += gone.length;

    // A row Tab hasn't seen is version 1; a changed one is the next version, the old one kept underneath (E7).
    // One insert per run of rows with no repeat, so a row the bank sends twice keeps both versions, in order.
    for (const run of runs(changed)) {
      const fresh: PlaidTransaction[] = [];
      const next: { old: Current; t: PlaidTransaction }[] = [];
      for (const t of run) {
        const old = latest.get(t.transaction_id);
        if (!old) fresh.push(t);
        else if (sameJson(old.raw, t)) counts.unchanged++;
        else next.push({ old, t });
      }
      if (fresh.length + next.length === 0) continue;
      const inserted = await tx.insert(s.transactions).values([...fresh.map((t) => values(t, 1)), ...next.map(({ old, t }) => values(t, old.version + 1))]).returning();
      for (const row of inserted) {
        const old = latest.get(row.providerTransactionId);
        latest.set(row.providerTransactionId, row);
        if (old) {
          steppedDown.push({ id: old.id, by: row.id });
          counts.modified++;
        } else {
          counts.added++;
          if (!row.pending) newPosted.push(row);
        }
      }
    }
    // Labels move to each new version while both are current (the write path sees only current rows); then the old ones step down.
    // Page by page, before a later page can drop the new version.
    counts.carried += await carryLabels(tx, item.userId, steppedDown.map((d) => ({ fromRowId: d.id, toRowId: d.by })));
    if (steppedDown.length > 0) {
      await tx.execute(sql`update transactions t set superseded_by_id = v.by::uuid
        from (values ${sql.join(
          steppedDown.map((d) => sql`(${d.id}::uuid, ${d.by})`),
          sql`, `,
        )}) as v(id, by)
        where t.id = v.id and t.user_id = ${item.userId}`);
    }
  }

  // Pending → posted. The bank names the pending row (E2), or the fixed rule finds the one match (E3); ties wait for you (E4).
  const moves: { fromRowId: string; toRowId: string }[] = [];
  const named = newPosted.flatMap((r) => (r.pendingTransactionId ? [r.pendingTransactionId] : []));
  await currentOf(named);
  const byRule: Current[] = [];
  for (const posted of newPosted) {
    if (!posted.pendingTransactionId) {
      byRule.push(posted);
      continue;
    }
    const pending = latest.get(posted.pendingTransactionId);
    if (pending?.pending) moves.push({ fromRowId: pending.id, toRowId: posted.id });
  }
  if (byRule.length > 0) {
    const pool = await strandedPending(tx, [...new Set(byRule.flatMap((r) => (r.accountId ? [r.accountId] : [])))]);
    const { paired } = matchPending(matchRows(pool), matchRows(byRule));
    for (const [postedId, pendingId] of paired) moves.push({ fromRowId: pendingId, toRowId: postedId });
  }
  counts.carried += await carryLabels(tx, item.userId, moves);

  const cursor = pages.at(-1)?.next_cursor;
  await tx
    .update(s.plaidItems)
    .set({ ...(cursor ? { syncCursor: cursor } : {}), lastSyncedAt: new Date(), syncError: null, syncErrorAt: null, syncingSince: null, historyStatus: historyOf(pages.at(-1)?.update_status) })
    .where(eq(s.plaidItems.id, item.id));
  return counts;
}

/** `changed` cut into runs in which no row appears twice, in order. */
function runs(changed: PlaidTransaction[]): PlaidTransaction[][] {
  const out: PlaidTransaction[][] = [];
  let run: PlaidTransaction[] = [];
  let seen = new Set<string>();
  for (const t of changed) {
    if (seen.has(t.transaction_id)) {
      out.push(run);
      run = [];
      seen = new Set();
    }
    run.push(t);
    seen.add(t.transaction_id);
  }
  if (run.length > 0) out.push(run);
  return out;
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
    .select({ ...matchColumns, providerTransactionId: s.transactions.providerTransactionId })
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

/** Rows for the pending rule; a row that needs attention (no amount) or one you added (no account) never matches. */
export const matchRows = (rows: Pick<Current, keyof typeof matchColumns>[]): MatchRow[] =>
  rows.flatMap((r) =>
    // A row that needs attention has no amount; a row you added is on no account and is never pending.
    r.amountCents === null || r.accountId === null
      ? []
      : [{ id: r.id, accountId: r.accountId, merchant: r.merchant, day: rowDay({ authorized_date: r.authorizedDate, date: r.postedDate ?? "" }), amountCents: r.amountCents }],
  );
