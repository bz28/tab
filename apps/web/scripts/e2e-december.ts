/**
 * Screen tests only: gives one signed-up test account a fresh made-up
 * December. Everything the account had (rows, labels, history) is wiped
 * first, then the month is loaded and labeled exactly as `seed:december`
 * does. Prints the fixture id → database id maps as JSON, so a test can find
 * "tickets" by its fixture name. With `--wipe` it only wipes, so the next
 * test file (Accounts seeds bare rows of its own) starts from nothing. Fake data only.
 *
 *   DATABASE_URL=... tsx --conditions=react-server scripts/e2e-december.ts <email> [--wipe]
 */
import { createDb, schema as s } from "@tab/db";
import { eq } from "drizzle-orm";

import { labelDecember, loadDecember } from "@/lib/server/labels/december";

const email = process.argv[2] ?? "";
// Only the accounts the screen tests make (e2e/fixtures.ts): this wipes everything an account has.
if (!/^demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@example\.com$/.test(email)) {
  throw new Error("e2e-december: only the screen tests' own demo-<uuid>@example.com accounts");
}
const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email));
  if (!user) throw new Error("e2e-december: no such test account");
  // Children before parents, so every foreign key holds as it goes.
  const tables = [
    s.labelEvents,
    s.transferPairs,
    s.onMeMarks,
    s.links,
    s.shares,
    s.labels,
    s.startingBalances,
    s.people,
    s.bankCategoryMappings,
    s.categories,
    s.transactions,
    s.accounts,
    s.plaidItems,
  ];
  await db.transaction(async (tx) => {
    for (const t of tables) await tx.delete(t).where(eq(t.userId, user.id));
  });
  if (process.argv[3] !== "--wipe") {
    const ids = await loadDecember(db, user.id);
    await labelDecember(db, user.id, ids);
    process.stdout.write(JSON.stringify(ids));
  }
} finally {
  await close();
}
