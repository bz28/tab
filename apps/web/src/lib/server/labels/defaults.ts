import "server-only";

import { type Db, schema as s, type UserTx, withUser } from "@tab/db";
import { and, eq, isNull } from "drizzle-orm";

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

/**
 * New rows never land in an archived category: archiving moves the bank's
 * categories that land in it, and the write path refuses any map that points
 * at one. A map written before that rule (archived while the bank still
 * pointed there) moves to No category here, through the write path as the
 * sync, one history entry per bank category, before the sync's new rows
 * arrive; rows already here keep theirs. Does nothing once none is left.
 */
export async function unmapArchived(tx: UserTx, userId: string): Promise<number> {
  const stale = await tx
    .select({ name: s.bankCategoryMappings.bankCategory })
    .from(s.bankCategoryMappings)
    .innerJoin(s.categories, eq(s.categories.id, s.bankCategoryMappings.categoryId))
    .where(and(eq(s.categories.archived, true), isNull(s.categories.mergedIntoId)));
  let moved = 0;
  for (const { name } of stale) {
    const result = await changeIn(tx, userId, "sync", { kind: "mapBankCategory", name, categoryId: null });
    if (result.ok && result.entry) moved++;
  }
  return moved;
}
