import { createDb, withUser } from "./client";
import * as s from "./schema";

/**
 * Seeds two fake users (never real people or real bank data) with people and
 * categories, so a local database has something to look at and the second
 * user shows the walls between users. The fake December's rows come from
 * packages/fixtures (PR 3) through Plaid's sandbox (PR 5).
 *
 *   DATABASE_URL=... pnpm --filter @tab/db db:seed
 *
 * Safe to run twice: users are matched by email.
 */
const FAKE_USERS = [
  { name: "Demo User", email: "demo@example.com" },
  { name: "Second Demo User", email: "second@example.com" },
];
const CATEGORIES = ["Restaurants", "Travel", "Groceries", "Concerts", "Other"];
const PEOPLE = [
  { name: "Alex", venmoHandle: "alex-example" },
  { name: "Sam", venmoHandle: "sam-example" },
  { name: "Jordan" },
];

const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  for (const fake of FAKE_USERS) {
    const inserted = await db.insert(s.users).values(fake).onConflictDoNothing({ target: s.users.email }).returning({ id: s.users.id });
    const user = inserted[0];
    if (!user) {
      console.log(`${fake.email} already seeded`);
      continue;
    }
    await withUser(db, user.id, async (tx) => {
      await tx.insert(s.categories).values(CATEGORIES.map((name) => ({ userId: user.id, name })));
      await tx.insert(s.people).values(PEOPLE.map((p) => ({ userId: user.id, ...p })));
    });
    console.log(`Seeded ${fake.email}`);
  }
} finally {
  await close();
}
