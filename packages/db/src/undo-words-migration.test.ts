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

  test("old undos and redos read as the change at the start of their chain, undid by their steps from it, and what they let go of apart", async () => {
    const db = testDb.db;
    const [user] = await db.insert(s.users).values({ name: "Demo", email: "demo-undo@example.com" }).returning({ id: s.users.id });
    const userId = user?.id ?? "";
    const entityId = crypto.randomUUID();
    const add = async (what: string, before: string, after: string, undoesId: string | null) =>
      (await db.insert(s.labelEvents).values({ userId, actor: "user", entity: "labels", entityId, what, beforeWords: before, afterWords: after, undoesId }).returning({ id: s.labelEvents.id }))[0]?.id ?? "";
    // The old way: an undo swapped the words and put "Undid: " in front, with what came loose after its after; a redo
    // took the undo's after as its before.
    const split = await add("Split", "just you", "you $22.50 · Sam Park $22.50", null);
    const undo = await add("Undid: Split", "you $22.50 · Sam Park $22.50", "just you, Sam Park's $22.50 link came loose", split);
    const redo = await add("Split", "just you, Sam Park's $22.50 link came loose", "you $22.50 · Sam Park $22.50", undo);
    // A category whose own name starts "Undid: " (the old undo took the prefix off).
    const moved = await add("Undid: Kids sits under", "none", "Fees", null);
    const movedUndo = await add("Kids sits under", "Fees", "none", moved);
    const movedRedo = await add("Undid: Kids sits under", "none", "Fees", movedUndo);
    expect(update).toBeDefined();
    await db.execute(sql.raw(update ?? ""));
    const read = async (id: string) => (await db.select().from(s.labelEvents).where(eq(s.labelEvents.id, id)))[0];
    const words = { what: "Split", beforeWords: "just you", afterWords: "you $22.50 · Sam Park $22.50" };
    expect(await read(split)).toMatchObject({ ...words, undid: false, letGoWords: "" });
    expect(await read(undo)).toMatchObject({ ...words, undid: true, letGoWords: "Sam Park's $22.50 link came loose" });
    expect(await read(redo)).toMatchObject({ ...words, undid: false, letGoWords: "" });
    const kids = { what: "Undid: Kids sits under", beforeWords: "none", afterWords: "Fees" };
    expect(await read(moved)).toMatchObject({ ...kids, undid: false });
    expect(await read(movedUndo)).toMatchObject({ ...kids, undid: true });
    expect(await read(movedRedo)).toMatchObject({ ...kids, undid: false });
  });
});
