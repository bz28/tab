/**
 * Gives everyone who signed up before Tab's starting categories existed the
 * set now, instead of at their next bank sync (which does it too). Each user
 * gets it once, through the write path as the sync, with history; anyone who
 * has it already is skipped, so running this twice changes nothing. It also
 * moves any bank category still landing in an archived category to No
 * category (`unmapArchived`, which the next sync would do too), and puts rows
 * whose only labels an older remap wrote back to as is (`backToAsIs`, the
 * same). Prints counts only.
 *
 *   DATABASE_URL=... pnpm --filter @tab/web categories:backfill
 */
import { createDb, schema as s, withUser } from "@tab/db";

import { addDefaultCategories, backToAsIs, unmapArchived } from "@/lib/server/labels/defaults";

const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  const users = await db.select({ id: s.users.id }).from(s.users);
  let added = 0;
  let unmapped = 0;
  let asIs = 0;
  for (const user of users) {
    if (await addDefaultCategories(db, user.id)) added++;
    unmapped += await withUser(db, user.id, (tx) => unmapArchived(tx, user.id));
    asIs += await withUser(db, user.id, (tx) => backToAsIs(tx, user.id));
  }
  console.log(`Starting categories: added for ${added} of ${users.length} users; the rest had them already.`);
  console.log(`Bank categories moved off archived categories: ${unmapped}.`);
  console.log(`Payments back as the bank labeled them (labels an older remap wrote): ${asIs}.`);
} finally {
  await close();
}
