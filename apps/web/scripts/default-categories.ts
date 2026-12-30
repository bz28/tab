/**
 * Gives everyone who signed up before Tab's starting categories existed the
 * set now, instead of at their next bank sync (which does it too). Each user
 * gets it once, through the write path as the sync, with history; anyone who
 * has it already is skipped, so running this twice changes nothing. Prints
 * counts only.
 *
 *   DATABASE_URL=... pnpm --filter @tab/web categories:backfill
 */
import { createDb, schema as s } from "@tab/db";

import { addDefaultCategories } from "@/lib/server/labels/defaults";

const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  const users = await db.select({ id: s.users.id }).from(s.users);
  let added = 0;
  for (const user of users) if (await addDefaultCategories(db, user.id)) added++;
  console.log(`Starting categories: added for ${added} of ${users.length} users; the rest had them already.`);
} finally {
  await close();
}
