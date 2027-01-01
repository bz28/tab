import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import * as s from "./schema";
import { createTestDatabase, testDatabaseUrl } from "./testing";

const serverUrl = testDatabaseUrl(process.env.DATABASE_URL);

// Migration 0014's data step, run again on rows written the old way: undos kept "Undid: " in `what` and their words
// swapped. Fake user and words only.
const update = readFileSync(new URL("../drizzle/0014_undo_words_apart.sql", import.meta.url), "utf8")
  .split("--> statement-breakpoint")
  .map((part) => part.trim())
  .find((part) => /UPDATE "label_events"/.test(part));

describe.skipIf(!serverUrl)("G23 undos written before `undid` read the same way after the migration", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => testDb?.drop());

  test("an old undo moves 'Undid: ' into undid and its words back into the change's order; a redo and a change stay as they are", async () => {
    const db = testDb.db;
    const [user] = await db.insert(s.users).values({ name: "Demo", email: "demo-undo@example.com" }).returning({ id: s.users.id });
    const userId = user?.id ?? "";
    const entityId = crypto.randomUUID();
    const row = (what: string, before: string, after: string, undoesId: string | null) => ({ userId, actor: "user" as const, entity: "labels", entityId, what, beforeWords: before, afterWords: after, undoesId });
    const [change] = await db.insert(s.labelEvents).values(row("Category", "Restaurants", "Bars", null)).returning({ id: s.labelEvents.id });
    const [undo] = await db.insert(s.labelEvents).values(row("Undid: Category", "Bars", "Restaurants", change?.id ?? null)).returning({ id: s.labelEvents.id });
    const [redo] = await db.insert(s.labelEvents).values(row("Category", "Restaurants", "Bars", undo?.id ?? null)).returning({ id: s.labelEvents.id });
    expect(update).toBeDefined();
    await db.execute(sql.raw(update ?? ""));
    const read = async (id: string | undefined) => (await db.select().from(s.labelEvents).where(eq(s.labelEvents.id, id ?? "")))[0];
    expect(await read(undo?.id)).toMatchObject({ what: "Category", undid: true, beforeWords: "Restaurants", afterWords: "Bars" });
    expect(await read(redo?.id)).toMatchObject({ what: "Category", undid: false, beforeWords: "Restaurants", afterWords: "Bars" });
    expect(await read(change?.id)).toMatchObject({ what: "Category", undid: false, beforeWords: "Restaurants", afterWords: "Bars" });
  });
});
