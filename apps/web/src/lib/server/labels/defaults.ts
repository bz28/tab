import "server-only";

import { type Db, schema as s, type UserTx, withUser } from "@tab/db";
import { and, eq } from "drizzle-orm";

import { changeIn } from "./write-path";

/**
 * Gives a user Tab's starting categories and maps the bank's categories to
 * them (`addDefaultCategories`, through the write path as the sync, with
 * history), once: if it has ever run for you, it never runs again, so a
 * starting category you renamed, merged or archived, or the whole set undone,
 * stays as you left it. Safe to call any number of times.
 */
export async function ensureDefaultCategories(tx: UserTx, userId: string): Promise<boolean> {
  const [done] = await tx
    .select({ id: s.labelEvents.id })
    .from(s.labelEvents)
    .where(and(eq(s.labelEvents.userId, userId), eq(s.labelEvents.entity, "addDefaultCategories")))
    .limit(1);
  if (done) return false;
  const result = await changeIn(tx, userId, "sync", { kind: "addDefaultCategories" });
  return result.ok && result.entry !== null;
}

/** The same, in a transaction of its own as the user: sign-up, and the backfill for people who signed up before it. */
export const addDefaultCategories = (db: Db, userId: string) => withUser(db, userId, (tx) => ensureDefaultCategories(tx, userId));
