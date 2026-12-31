import { schema as s } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { addDefaultCategories } from "./defaults";
import { labelDecember, loadDecember } from "./december";
import { readTab } from "./read";

/**
 * `pnpm demo` and `seed:december` load the made-up December into an account
 * made by sign-up, which already has Tab's starting categories and where the
 * bank's words land (L3). December reuses them: no duplicate, no clash, and
 * your mappings stay yours.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("R13 the made-up December loads into a signed-up account", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  test("R13 sign-up's starting categories first, then December: it loads, labels, and makes no second category of a name", async () => {
    const [user] = await testDb.db.insert(s.users).values({ name: "Demo", email: "demo-seed@example.com" }).returning({ id: s.users.id });
    if (!user) throw new Error("no user");
    expect(await addDefaultCategories(testDb.db, user.id)).toBe(true);
    const before = await readTab(testDb.db, user.id);
    const ids = await loadDecember(testDb.db, user.id);
    await labelDecember(testDb.db, user.id, ids);
    const view = await readTab(testDb.db, user.id);
    expect(view.rows.length).toBeGreaterThan(20);
    const names = view.state.categories.filter((c) => !c.mergedInto).map((c) => c.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    // Every mapping sign-up made is still as it was.
    for (const [words, id] of Object.entries(before.state.bankMap)) expect(view.state.bankMap[words]).toBe(id);
  });
});
