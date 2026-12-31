import "server-only";
import { encryptToken, schema as s, type UserTx, withUser } from "@tab/db";
import { and, eq, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { errorKind, TOKEN_UNREADABLE, worthSyncing } from "@/lib/plaid/login-state";

import { changeIn } from "@/lib/server/labels/write-path";
import { LOGIN_REQUIRED } from "./api";
import { log } from "./log";
import { accountFromPlaid } from "./map";
import { readAccessToken, recordSyncError, type SyncDeps, syncErrorCode, syncItem, TokenUnreadableError } from "./sync";

/**
 * Connecting, reconnecting and disconnecting a bank (F2, E9, F4). The access
 * token is swapped for on the server, stored encrypted, and read back only
 * here and in the sync, by the owner connection, always for the signed-in
 * user's own item. It never leaves the server.
 */

/** The signed-in user's connected item (its id and owner, and its stored token), or null when it isn't theirs (or is disconnected). */
async function itemOf(deps: SyncDeps, userId: string, itemId: string) {
  const [item] = await deps.db
    .select({ id: s.plaidItems.id, userId: s.plaidItems.userId, token: s.plaidItems.accessTokenEncrypted })
    .from(s.plaidItems)
    .where(and(eq(s.plaidItems.id, itemId), eq(s.plaidItems.userId, userId), isNotNull(s.plaidItems.accessTokenEncrypted)));
  return item?.token ? { id: item.id, userId: item.userId, token: item.token } : null;
}

/**
 * A token for Plaid's window: a new connection, or (with an item) signing in again to that one (Plaid's update mode).
 * Null: not your item. "unreadable": Tab can't read that login's saved access, so Plaid can't reopen it; that's kept
 * on the login, and Accounts then offers Disconnect.
 */
export async function linkToken(deps: SyncDeps, userId: string, itemId?: string): Promise<string | "unreadable" | null> {
  if (!itemId) return deps.plaid.createLinkToken({ userId });
  const item = await itemOf(deps, userId, itemId);
  if (!item) return null;
  let accessToken: string;
  try {
    accessToken = readAccessToken(item.token, deps.tokenKey);
  } catch (error) {
    if (!(error instanceof TokenUnreadableError)) throw error;
    await recordSyncError(deps, item, TOKEN_UNREADABLE);
    log("item.token_unreadable", { item: item.id });
    return "unreadable";
  }
  return deps.plaid.createLinkToken({ userId, accessToken });
}

/** Why a connection was refused: that bank login is in Tab already (still syncing, or disconnected with its history kept). */
export type Duplicate = { duplicate: "connected" | "kept"; name: string };

/**
 * Plaid's window finished: swap its one-time token for an access token, store
 * it encrypted, and pull the rows. A login Tab already has is refused (and the
 * new access revoked): Plaid gives a second connection new ids for the same
 * rows, so taking it would count the same money twice.
 */
export async function connect(deps: SyncDeps, userId: string, publicToken: string): Promise<{ itemId: string } | Duplicate> {
  const { accessToken, plaidItemId } = await deps.plaid.exchangePublicToken(publicToken);
  const [institution, accounts] = await Promise.all([deps.plaid.institution(accessToken), deps.plaid.accounts(accessToken)]);
  const result = await withUser(deps.db, userId, async (tx) => {
    const duplicate = await sameLogin(tx, institution.id, accounts.map(accountFromPlaid));
    if (duplicate) return duplicate;
    const [item] = await tx
      .insert(s.plaidItems)
      .values({ userId, plaidItemId, institutionId: institution.id, institutionName: institution.name, accessTokenEncrypted: encryptToken(accessToken, deps.tokenKey) })
      .returning({ id: s.plaidItems.id });
    if (!item) throw new Error("connect: insert returned nothing");
    // Its accounts now, not at the first sync: if that sync fails, the duplicate check above still sees this login.
    if (accounts.length) await tx.insert(s.accounts).values(accounts.map((a) => ({ userId, plaidItemId: item.id, ...accountFromPlaid(a) }))).onConflictDoNothing();
    return { itemId: item.id };
  });
  if ("duplicate" in result) {
    // The new access Plaid just gave is given up; if Plaid can't take that now, it's owed (the token kept encrypted, never in the clear).
    const stored = encryptToken(accessToken, deps.tokenKey);
    const revoke = await revokeAtPlaid(deps, null, stored);
    if (revoke.outcome === "owed") await oweRevoke(deps, stored, revoke.code);
    log("item.duplicate_refused", { kind: result.duplicate });
    return result;
  }
  log("item.connected", { item: result.itemId });
  await syncQuietly(deps, result.itemId);
  return result;
}

/** Your login at the same bank with an account of the same name and last four digits (Plaid's own duplicate check), if any. */
async function sameLogin(tx: UserTx, institutionId: string | null, accounts: { name: string; mask: string | null }[]): Promise<Duplicate | null> {
  if (!institutionId) return null;
  const mine = await tx
    .select({ name: s.accounts.name, mask: s.accounts.mask, disconnectedAt: s.plaidItems.disconnectedAt, institution: s.plaidItems.institutionName })
    .from(s.accounts)
    .innerJoin(s.plaidItems, eq(s.plaidItems.id, s.accounts.plaidItemId))
    .where(eq(s.plaidItems.institutionId, institutionId));
  const match = mine.find((m) => accounts.some((a) => a.name === m.name && a.mask === m.mask));
  if (!match) return null;
  return { duplicate: match.disconnectedAt ? "kept" : "connected", name: match.institution ?? match.name };
}

/**
 * You signed in again through Plaid's window (E9): sync now, nothing lost. Its
 * state changes only by what that sync finds: one that works clears "sign in
 * again"; one that fails keeps what stopped it. False: not your item.
 */
export async function reconnected(deps: SyncDeps, userId: string, itemId: string): Promise<boolean> {
  if (!(await itemOf(deps, userId, itemId))) return false;
  await syncQuietly(deps, itemId);
  return true;
}

/** Plaid says these mean the access is already gone, which is what disconnecting wants. */
const ALREADY_REVOKED = new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);

/**
 * Disconnect (F4, L10). It always works: the token is cleared and the login
 * marked disconnected (its history kept), whatever Plaid says. Giving up Tab's
 * access at Plaid comes first and never stops it: if Plaid can't be reached,
 * the revoke is owed and the daily sync retries it (retryRevokes); if it never
 * could work (a token Tab can't read), that's logged with its code. Then, if you chose, the
 * history goes (every row of its accounts and everything on them). A history
 * kept earlier can be deleted later the same way. If deleting fails, the login
 * is still disconnected and its history still there. False: not your item.
 */
export async function disconnect(deps: SyncDeps, userId: string, itemId: string, history: "keep" | "delete"): Promise<boolean> {
  const [item] = await deps.db
    .select({ token: s.plaidItems.accessTokenEncrypted })
    .from(s.plaidItems)
    .where(and(eq(s.plaidItems.id, itemId), eq(s.plaidItems.userId, userId)));
  if (!item) return false;
  if (item.token) {
    const revoke = await revokeAtPlaid(deps, itemId, item.token);
    const disconnected = { accessTokenEncrypted: null, disconnectedAt: new Date(), syncError: null, syncErrorAt: null, syncingSince: null };
    if (revoke.outcome === "owed") {
      // The token moves from the login to the revokes owed in one transaction: it's in exactly one place, never lost, and a
      // revoke is owed only for a login that's disconnected. As the owner (the app role can't touch revokes owed), scoped to
      // your own login. If it fails, nothing changed: the login keeps its token, and Disconnect can be pressed again.
      await deps.db.transaction(async (tx) => {
        await tx.insert(s.plaidRevokesOwed).values({ itemId, accessTokenEncrypted: item.token!, lastError: revoke.code });
        await tx.update(s.plaidItems).set(disconnected).where(and(eq(s.plaidItems.id, itemId), eq(s.plaidItems.userId, userId)));
      });
      log("item.revoke_owed", { item: itemId, code: revoke.code });
    } else {
      await withUser(deps.db, userId, (tx) => tx.update(s.plaidItems).set(disconnected).where(eq(s.plaidItems.id, itemId)));
    }
  }
  if (history === "delete") {
    await withUser(deps.db, userId, async (tx) => {
      // A refund elsewhere of a row that's going loses its charge: it becomes Income, through the write path, with history.
      const refunds = await tx
        .select({ rowId: s.labels.transactionId })
        .from(s.labels)
        .where(sql`${s.labels.refundOfTransactionId} in (select t.id from transactions t join accounts a on a.id = t.account_id where a.plaid_item_id = ${itemId})
          and ${s.labels.transactionId} not in (select t.id from transactions t join accounts a on a.id = t.account_id where a.plaid_item_id = ${itemId})`);
      for (const { rowId } of refunds) await changeIn(tx, userId, "user", { kind: "setType", rowId, type: "Income" });
      await tx.execute(sql`select delete_plaid_item_history(${itemId}::uuid)`);
    });
  }
  log("item.disconnected", { item: itemId, history });
  return true;
}

/**
 * Gives up Tab's access to a login at Plaid (/item/remove), never throwing:
 * "revoked" when Plaid took it or the access was already gone; "impossible"
 * when no try ever could (Tab can't read the token, or Plaid says it's gone
 * for good), logged with its code; "owed" when Plaid couldn't be reached or
 * had a moment: the caller owes the revoke (oweRevoke), so it's retried.
 */
async function revokeAtPlaid(deps: SyncDeps, itemId: string | null, stored: string): Promise<{ outcome: "revoked" | "impossible" } | { outcome: "owed"; code: string }> {
  try {
    await deps.plaid.removeItem(readAccessToken(stored, deps.tokenKey));
    return { outcome: "revoked" };
  } catch (error) {
    const code = syncErrorCode(error);
    if (ALREADY_REVOKED.has(code)) return { outcome: "revoked" };
    log("item.revoke_failed", { item: itemId ?? REFUSED, code });
    return errorKind(code) === "temporary" ? { outcome: "owed", code } : { outcome: "impossible" };
  }
}

/** The log's name for a second connection Tab refused (F2): it never became a login, so it has no id. */
const REFUSED = "refused_connection";

/** A revoke Plaid couldn't take just now, for a second connection Tab refused: the encrypted token waits in plaid_revokes_owed (owner only) for retryRevokes. */
async function oweRevoke(deps: SyncDeps, stored: string, code: string): Promise<void> {
  await deps.db.insert(s.plaidRevokesOwed).values({ itemId: null, accessTokenEncrypted: stored, lastError: code });
  log("item.revoke_owed", { item: REFUSED, code });
}

/**
 * The daily sync's first step: every revoke still owed, tried again. One Plaid
 * takes (or that can never work) is done and forgotten, token and all; one that
 * fails for now waits for tomorrow. Returns how many are still owed.
 */
export async function retryRevokes(deps: SyncDeps): Promise<number> {
  const owed = await deps.db.select().from(s.plaidRevokesOwed);
  let left = 0;
  for (const o of owed) {
    const result = await revokeAtPlaid(deps, o.itemId, o.accessTokenEncrypted);
    if (result.outcome === "owed") {
      left++;
      await deps.db.update(s.plaidRevokesOwed).set({ lastError: result.code, lastTriedAt: new Date() }).where(eq(s.plaidRevokesOwed.id, o.id));
    } else {
      await deps.db.delete(s.plaidRevokesOwed).where(eq(s.plaidRevokesOwed.id, o.id));
      if (result.outcome === "revoked") log("item.revoked_later", { item: o.itemId ?? REFUSED });
    }
  }
  return left;
}

/** One login's part of the daily sync: what it brought in, or the Plaid error code it stopped on (also kept as its sync_error). */
export type LoginRun =
  | { item: string; status: "ok"; added: number; modified: number; removed: number; paired: number }
  | { item: string; status: "login_required" | "disconnected" }
  | { item: string; status: "failed"; code: string };

/** What the daily sync did, login by login, and in all. */
export interface DailyRun {
  logins: number;
  ok: number;
  failed: number;
  loginRequired: number;
  /** Revokes at Plaid still owed after today's retry (Disconnect while Plaid was down). */
  revokesOwed: number;
  added: number;
  paired: number;
  runs: LoginRun[];
}

/** How many logins sync at once: each its own transaction (and connection), so a slow bank doesn't hold up the rest. */
export const SYNC_AT_ONCE = 4;

/**
 * The daily safety sync: every connected login a sync could help (not one
 * waiting on your sign-in, nor one that can't sync again: login-state.ts). Each login is its own unit, in its own transaction, several at a
 * time: one that fails (its error kept as its sync_error, for Accounts) or is
 * slow doesn't stop or roll back the others. Returns what each did.
 */
export async function syncAll(deps: SyncDeps): Promise<DailyRun> {
  const revokesOwed = await retryRevokes(deps);
  const items = await deps.db
    .select({ id: s.plaidItems.id, syncError: s.plaidItems.syncError })
    .from(s.plaidItems)
    .where(isNotNull(s.plaidItems.accessTokenEncrypted))
    .then((all) => all.filter((i) => worthSyncing(i.syncError)));
  const runs: LoginRun[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) {
      const id = items[i]!.id;
      try {
        const result = await syncItem(deps, id);
        runs[i] = result.status === "ok" ? { item: id, status: "ok", added: result.added, modified: result.modified, removed: result.removed, paired: result.paired } : { item: id, status: result.status };
      } catch (error) {
        // syncItem already kept the code as the login's sync_error and logged it.
        runs[i] = { item: id, status: "failed", code: syncErrorCode(error) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SYNC_AT_ONCE, items.length) }, worker));
  const count = (status: LoginRun["status"]) => runs.filter((r) => r.status === status).length;
  const run: DailyRun = {
    logins: items.length,
    ok: count("ok"),
    failed: count("failed"),
    loginRequired: count("login_required"),
    revokesOwed,
    added: runs.reduce((n, r) => n + (r.status === "ok" ? r.added : 0), 0),
    paired: runs.reduce((n, r) => n + (r.status === "ok" ? r.paired : 0), 0),
    runs,
  };
  log("daily_sync.done", { logins: run.logins, ok: run.ok, failed: run.failed, login_required: run.loginRequired, revokes_owed: run.revokesOwed, added: run.added, paired: run.paired });
  return run;
}

/** A webhook named this Plaid item: find Tab's item for it (any user's: Plaid's item ids are unique). */
export async function itemForPlaidId(deps: SyncDeps, plaidItemId: string) {
  const [item] = await deps.db
    .select({ id: s.plaidItems.id, userId: s.plaidItems.userId })
    .from(s.plaidItems)
    .where(and(eq(s.plaidItems.plaidItemId, plaidItemId), isNotNull(s.plaidItems.accessTokenEncrypted)));
  return item ?? null;
}

/** Plaid's ping says the login expired (E9): kept like a sync that stopped on it, so Accounts and Home show Reconnect. */
export async function markLoginRequired(deps: SyncDeps, item: { id: string; userId: string }) {
  await recordSyncError(deps, item, LOGIN_REQUIRED);
}

/** Sync now and Retry: one ask per login a minute. Plaid only has what the bank last sent it, so asking more often finds nothing new. */
export const SYNC_NOW_EVERY_MS = 60_000;

/** What asking for a sync now did. */
export type SyncNowResult =
  | { status: "ok"; added: number }
  /** It didn't finish; the login keeps why (Accounts shows it). `retrying`: it's temporary, and Tab tries again on its own. */
  | { status: "failed"; retrying: boolean }
  /** Plaid needs you to sign in to the bank again (Reconnect). */
  | { status: "login_required" }
  /** Asked less than a minute ago: try again in this many seconds. */
  | { status: "wait"; seconds: number };

/**
 * Sync now (and Retry, L2): pull what Plaid has for your own connected login
 * right away, through /transactions/sync (no billed /transactions/refresh).
 * The ask is claimed in one UPDATE, as you, only if the last one was a minute
 * ago or more, so two taps at once (or two tabs) can't both start a sync.
 * Null: not yours, or disconnected.
 */
export async function syncNow(deps: SyncDeps, userId: string, itemId: string, now: Date = new Date()): Promise<SyncNowResult | null> {
  const since = new Date(now.getTime() - SYNC_NOW_EVERY_MS);
  const claimed = await withUser(deps.db, userId, (tx) =>
    tx
      .update(s.plaidItems)
      .set({ syncRequestedAt: now })
      .where(and(eq(s.plaidItems.id, itemId), isNull(s.plaidItems.disconnectedAt), or(isNull(s.plaidItems.syncRequestedAt), lte(s.plaidItems.syncRequestedAt, since))))
      .returning({ id: s.plaidItems.id }),
  );
  if (claimed.length === 0) {
    const [item] = await withUser(deps.db, userId, (tx) =>
      tx.select({ asked: s.plaidItems.syncRequestedAt, disconnectedAt: s.plaidItems.disconnectedAt }).from(s.plaidItems).where(eq(s.plaidItems.id, itemId)),
    );
    if (!item || item.disconnectedAt || !item.asked) return null;
    return { status: "wait", seconds: Math.max(1, Math.ceil((item.asked.getTime() + SYNC_NOW_EVERY_MS - now.getTime()) / 1000)) };
  }
  try {
    const result = await syncItem(deps, itemId);
    if (result.status === "ok") return { status: "ok", added: result.added };
    return result.status === "login_required" ? { status: "login_required" } : null;
  } catch (error) {
    // syncItem already kept and logged the error code; never the error itself.
    return { status: "failed", retrying: errorKind(syncErrorCode(error)) === "temporary" };
  }
}

/** Sync, logging (not throwing) a failure: the rows come on the next ping or the daily sync. */
export async function syncQuietly(deps: SyncDeps, itemId: string): Promise<boolean> {
  try {
    await syncItem(deps, itemId);
    return true;
  } catch {
    // syncItem already kept and logged the error code (the login shows it); the next ping or the daily sync tries again if that can help.
    return false;
  }
}
