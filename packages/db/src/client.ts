import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Opens a database connection from a connection string. The caller passes
 * the URL (from env on the server), so nothing here reads secrets itself and
 * nothing logs the URL.
 *
 * The connection is the table owner, which row-level security doesn't limit.
 * Only Better Auth, migrations, the seed's user rows and (from PR 5) the sync
 * job's cross-user work use it directly; everything done for a user goes
 * through withUser, where row-level security applies.
 */
export function createDb(databaseUrl: string, options: { onQuery?: () => void } = {}) {
  if (!databaseUrl) {
    throw new Error("createDb: DATABASE_URL is empty");
  }
  // `onQuery` (tests only) is told of every statement sent: how a test counts a sync's round trips.
  const client = postgres(driverUrl(databaseUrl), { max: 5, onnotice: () => {}, ...(options.onQuery ? { debug: options.onQuery } : {}) });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}

/**
 * The URL as the driver takes it. Neon's connection strings end in
 * `channel_binding=require`, a libpq option postgres.js doesn't know: it would
 * send it to the server as a setting, and Postgres refuses the connection
 * ("unrecognized configuration parameter"). TLS still comes from `sslmode`.
 */
export function driverUrl(databaseUrl: string): string {
  if (!databaseUrl.includes("channel_binding")) return databaseUrl;
  const url = new URL(databaseUrl);
  url.searchParams.delete("channel_binding");
  return url.toString();
}

export type Db = ReturnType<typeof createDb>["db"];
export type UserTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in a transaction as the signed-in user: switches to the tab_app
 * role and sets app.user_id, both for this transaction only (SET LOCAL), so
 * Postgres's row-level security shows and accepts only that user's rows.
 * Nothing leaks to the next request on the same pooled connection.
 */
export async function withUser<T>(db: Db, userId: string, fn: (tx: UserTx) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) {
    throw new Error("withUser: userId is not a uuid");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role tab_app`);
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}
