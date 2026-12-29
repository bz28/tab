import "server-only";
import { createDb, withUser, type Db, type UserTx } from "@tab/db";

// One pool per server process (kept on globalThis so dev reloads don't open more).
const g = globalThis as { tabDb?: Db };

/**
 * The table owner's connection. Row-level security doesn't limit it, so only
 * Better Auth (auth.ts) uses it. Everything else goes through asUser.
 */
export function ownerDb(): Db {
  if (!g.tabDb) {
    g.tabDb = createDb(process.env.DATABASE_URL ?? "").db;
  }
  return g.tabDb;
}

/** Runs queries as the signed-in user: Postgres shows and accepts only their rows. */
export function asUser<T>(userId: string, fn: (tx: UserTx) => Promise<T>): Promise<T> {
  return withUser(ownerDb(), userId, fn);
}
