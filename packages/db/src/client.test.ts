import { sql } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { createDb } from "./client";

describe("createDb", () => {
  test("refuses an empty connection string", () => {
    expect(() => createDb("")).toThrow("DATABASE_URL is empty");
  });
});

// Needs a real Postgres. CI provides one (and sets DATABASE_URL); locally,
// set DATABASE_URL to run it. CI also sets REQUIRE_DATABASE=1 so a missing
// database fails the run instead of quietly skipping.
const url = process.env.DATABASE_URL;
if (process.env.REQUIRE_DATABASE === "1" && !url) {
  throw new Error("REQUIRE_DATABASE=1 but DATABASE_URL is not set");
}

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
});
