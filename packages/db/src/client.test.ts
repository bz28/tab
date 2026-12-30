import { sql } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { createDb } from "./client";
import { testDatabaseUrl } from "./testing";

describe("createDb", () => {
  test("refuses an empty connection string", () => {
    expect(() => createDb("")).toThrow("DATABASE_URL is empty");
  });
});

// Needs a real Postgres. CI provides one (and sets DATABASE_URL); locally,
// set DATABASE_URL to run it. CI also sets REQUIRE_DATABASE=1 so a missing
// database fails the run instead of quietly skipping.
const url = testDatabaseUrl(process.env.DATABASE_URL);

describe.skipIf(!url)("Postgres", () => {
  test("answers a query", async () => {
    const { db, close } = createDb(url ?? "");
    try {
      const rows = await db.execute(sql`select 1 as one`);
      expect(rows[0]).toEqual({ one: 1 });
    } finally {
      await close();
    }
  });

  test("K5 connects with a Neon-style URL ending in channel_binding=require", async () => {
    const neonStyle = new URL(url ?? "");
    neonStyle.searchParams.set("channel_binding", "require");
    const { db, close } = createDb(neonStyle.toString());
    try {
      expect((await db.execute(sql`select 1 as one`))[0]).toEqual({ one: 1 });
    } finally {
      await close();
    }
  });
});

describe("testDatabaseUrl", () => {
  test("an empty or missing URL means no database, whatever DATABASE_URL says", () => {
    const saved = process.env.REQUIRE_DATABASE;
    delete process.env.REQUIRE_DATABASE;
    try {
      expect(testDatabaseUrl("")).toBeUndefined();
      expect(testDatabaseUrl(undefined)).toBeUndefined();
      expect(testDatabaseUrl("postgres://x")).toBe("postgres://x");
      process.env.REQUIRE_DATABASE = "1";
      expect(() => testDatabaseUrl("")).toThrow(/REQUIRE_DATABASE/);
    } finally {
      if (saved === undefined) delete process.env.REQUIRE_DATABASE;
      else process.env.REQUIRE_DATABASE = saved;
    }
  });
});
