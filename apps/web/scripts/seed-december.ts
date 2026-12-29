/**
 * Loads the made-up December into one fake user, with a few rows already
 * split, linked, refunded and paired (by the sync's pairing run) through the write path (so they have
 * history), for the screens and the demo. Fake data only.
 *
 *   DATABASE_URL=... pnpm --filter @tab/web seed:december
 *   SEED_EMAIL=you@example.com ...   (load it into the account you signed up with)
 *
 * Safe to run twice: a user who already has rows is left alone.
 */
import { createDb, schema as s } from "@tab/db";
import { eq } from "drizzle-orm";

import { labelDecember, loadDecember } from "@/lib/server/labels/december";

const email = process.env.SEED_EMAIL || "december@example.com";
const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  const [found] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email));
  const user = found ?? (await db.insert(s.users).values({ name: "December Demo", email }).returning({ id: s.users.id }))[0];
  if (!user) throw new Error("no user");
  const [anyRow] = await db.select({ id: s.transactions.id }).from(s.transactions).where(eq(s.transactions.userId, user.id)).limit(1);
  if (anyRow) {
    console.log(`${email} already has rows; left alone`);
  } else {
    await labelDecember(db, user.id, await loadDecember(db, user.id));
    console.log(`Loaded the made-up December into ${email}`);
  }
} finally {
  await close();
}
