import "server-only";

import { type Db, schema as s, type UserTx, withUser } from "@tab/db";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { remapOnly, REMAP_KINDS, type LabelsEvent } from "@/lib/labels/remap-only";

import { changeIn, lockUser } from "./write-path";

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

/**
 * Remaps, archives and merges once wrote labels on rows you never labeled, to keep their category; that froze the
 * type they had then and made them look changed by you. They write none now (`landed`). Here, rows whose labels your
 * history shows only a remap, an archive or a merge ever set (`remapOnly`) go back to as is, in the same category,
 * through the write path as the sync, with history, in one entry (one Undo), before the sync's new rows arrive.
 * Labels anyone else set or touched, an Undo included, stay exactly as they are; undoing this entry makes them yours. It reads
 * history only while an old remap's labels are newer than the last time it put rows back: a user who never had one
 * never pays for it, and once it has put rows back it stops. (If none of them qualifies, nothing is written, so it
 * looks again at the next sync: one read of the history, for the few users with old remap labels none of which
 * qualifies. Once it has run, no row can become a remap's alone again: remaps write no labels, and an Undo makes what
 * it puts back yours.)
 */
export async function backToAsIs(tx: UserTx, userId: string): Promise<number> {
  // The history read is the history the change is planned on: no change of yours lands in between.
  await lockUser(tx, userId);
  const kinds = sql.join([...REMAP_KINDS].map((k) => sql`${k}`), sql`, `);
  // Only while a remap that wrote labels on a row that had none (which no remap does any more; a merge still moves
  // labels you set, which isn't that) is newer than the last time this put rows back.
  const [due] = await tx.execute<{ due: boolean }>(sql`
    select coalesce(max(e.created_at) filter (where e.entity in (${kinds})
        and exists (select 1 from jsonb_array_elements(coalesce(e.before, '[]'::jsonb)) b where b->'slot'->>'k' = 'labels' and not (b ? 'value')))
      > coalesce(max(e.created_at) filter (where e.entity = 'backToAsIs'), '-infinity'), false) as due
    from label_events e where e.user_id = ${userId}`);
  if (!due?.due) return 0;
  const touched = await tx.execute<{ id: string; kind: string; row_id: string; had: boolean; has: boolean }>(sql`
    select e.id::text as id, e.entity as kind, b.elem->'slot'->>'rowId' as row_id,
      b.elem ? 'value' as had, coalesce(e.after->(b.n::int - 1) ? 'value', false) as has
    from label_events e, jsonb_array_elements(coalesce(e.before, '[]'::jsonb)) with ordinality as b(elem, n)
    where e.user_id = ${userId} and b.elem->'slot'->>'k' = 'labels'
    order by e.created_at, e.id, b.n`);
  const events: LabelsEvent[] = [];
  for (const t of touched) {
    const last = events.at(-1);
    const event = last?.id === t.id ? last : { id: t.id, kind: t.kind, rows: [] };
    if (event !== last) events.push(event);
    event.rows.push({ rowId: t.row_id, had: t.had, has: t.has });
  }
  const candidates = [...remapOnly(events)];
  // Of those, the rows that still have labels (the rest are as is already).
  const labeled = candidates.length
    ? await tx
        .select({ id: s.labels.transactionId })
        .from(s.labels)
        .where(and(eq(s.labels.userId, userId), isNotNull(s.labels.type), inArray(s.labels.transactionId, candidates)))
    : [];
  if (labeled.length === 0) return 0;
  const result = await changeIn(tx, userId, "sync", { kind: "backToAsIs", rowIds: labeled.map((l) => l.id) });
  return result.ok && result.entry ? result.entry.rows.length : 0;
}
