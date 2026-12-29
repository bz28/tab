import "server-only";
import { decryptToken, encryptToken, schema as s, withUser } from "@tab/db";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import { PlaidApiError } from "./api";
import { log } from "./log";
import { type SyncDeps, syncItem } from "./sync";

/**
 * Connecting, reconnecting and disconnecting a bank (F2, E9, F4). The access
 * token is swapped for on the server, stored encrypted, and read back only
 * here and in the sync, by the owner connection, always for the signed-in
 * user's own item. It never leaves the server.
 */

/** The signed-in user's item and its token, or null when it isn't theirs (or is disconnected). */
async function tokenOf(deps: SyncDeps, userId: string, itemId: string) {
  const [item] = await deps.db
    .select({ token: s.plaidItems.accessTokenEncrypted })
    .from(s.plaidItems)
    .where(and(eq(s.plaidItems.id, itemId), eq(s.plaidItems.userId, userId), isNotNull(s.plaidItems.accessTokenEncrypted)));
  return item?.token ? decryptToken(item.token, deps.tokenKey) : null;
}

/** A token for Plaid's window: a new connection, or (with an item) signing in again to that one. Null: not your item. */
export async function linkToken(deps: SyncDeps, userId: string, itemId?: string): Promise<string | null> {
  if (!itemId) return deps.plaid.createLinkToken({ userId });
  const accessToken = await tokenOf(deps, userId, itemId);
  return accessToken ? deps.plaid.createLinkToken({ userId, accessToken }) : null;
}

/** Plaid's window finished: swap its one-time token for an access token, store it encrypted, and pull the rows. */
export async function connect(deps: SyncDeps, userId: string, publicToken: string): Promise<{ itemId: string }> {
  const { accessToken, plaidItemId } = await deps.plaid.exchangePublicToken(publicToken);
  const institution = await deps.plaid.institution(accessToken);
  const [item] = await withUser(deps.db, userId, (tx) =>
    tx
      .insert(s.plaidItems)
      .values({
        userId,
        plaidItemId,
        institutionId: institution.id,
        institutionName: institution.name,
        accessTokenEncrypted: encryptToken(accessToken, deps.tokenKey),
      })
      .returning({ id: s.plaidItems.id }),
  );
  if (!item) throw new Error("connect: insert returned nothing");
  log("item.connected", { item: item.id });
  await syncQuietly(deps, item.id);
  return { itemId: item.id };
}

/** You signed in again through Plaid's window (E9): syncing again, nothing lost. False: not your item. */
export async function reconnected(deps: SyncDeps, userId: string, itemId: string): Promise<boolean> {
  const updated = await withUser(deps.db, userId, (tx) =>
    tx
      .update(s.plaidItems)
      .set({ status: "ok" })
      .where(and(eq(s.plaidItems.id, itemId), isNull(s.plaidItems.disconnectedAt)))
      .returning({ id: s.plaidItems.id }),
  );
  if (updated.length === 0) return false;
  await syncQuietly(deps, itemId);
  return true;
}

/** Plaid says these mean the access is already gone, which is what disconnecting wants. */
const ALREADY_REVOKED = new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);

/**
 * Disconnect (F4): revoke Tab's access at Plaid first, then keep the history
 * (the item stays, marked disconnected, its token gone) or delete it (every
 * row of its accounts and everything on them). False: not your item.
 */
export async function disconnect(deps: SyncDeps, userId: string, itemId: string, history: "keep" | "delete"): Promise<boolean> {
  const accessToken = await tokenOf(deps, userId, itemId);
  if (!accessToken) return false;
  try {
    await deps.plaid.removeItem(accessToken);
  } catch (error) {
    if (!(error instanceof PlaidApiError && ALREADY_REVOKED.has(error.code))) throw error;
  }
  await withUser(deps.db, userId, async (tx) => {
    if (history === "delete") await tx.execute(sql`select delete_plaid_item_history(${itemId}::uuid)`);
    else await tx.update(s.plaidItems).set({ accessTokenEncrypted: null, disconnectedAt: new Date() }).where(eq(s.plaidItems.id, itemId));
  });
  log("item.disconnected", { item: itemId, history });
  return true;
}

/** Syncs every connected item that isn't waiting on a sign-in: the daily safety sync. One failing item doesn't stop the rest. */
export async function syncAll(deps: SyncDeps): Promise<{ synced: number; failed: number }> {
  const items = await deps.db
    .select({ id: s.plaidItems.id })
    .from(s.plaidItems)
    .where(and(isNotNull(s.plaidItems.accessTokenEncrypted), eq(s.plaidItems.status, "ok")));
  let failed = 0;
  for (const item of items) if (!(await syncQuietly(deps, item.id))) failed++;
  return { synced: items.length - failed, failed };
}

/** A webhook named this Plaid item: find Tab's item for it (any user's: Plaid's item ids are unique). */
export async function itemForPlaidId(deps: SyncDeps, plaidItemId: string) {
  const [item] = await deps.db
    .select({ id: s.plaidItems.id, userId: s.plaidItems.userId })
    .from(s.plaidItems)
    .where(and(eq(s.plaidItems.plaidItemId, plaidItemId), isNotNull(s.plaidItems.accessTokenEncrypted)));
  return item ?? null;
}

/** Plaid says the login expired (E9): the Accounts screen shows Reconnect. */
export async function markLoginRequired(deps: SyncDeps, item: { id: string; userId: string }) {
  await withUser(deps.db, item.userId, (tx) => tx.update(s.plaidItems).set({ status: "login_required" }).where(eq(s.plaidItems.id, item.id)));
}

/** Sync, logging (not throwing) a failure: the rows come on the next ping or the daily sync. */
export async function syncQuietly(deps: SyncDeps, itemId: string): Promise<boolean> {
  try {
    await syncItem(deps, itemId);
    return true;
  } catch {
    // syncItem already logged the Plaid error code; never the error itself.
    log("sync.retry_later", { item: itemId });
    return false;
  }
}
