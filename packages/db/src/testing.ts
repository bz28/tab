import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { createDb } from "./client";
import { runMigrations } from "./migrate";

/**
 * A fresh, migrated database for one test file, dropped afterwards. Test files
 * (and packages) run in parallel against one server, so each gets its own.
 * `serverUrl` is DATABASE_URL; its user must be able to create databases.
 */
export async function createTestDatabase(serverUrl: string) {
  const name = `tab_t_${randomBytes(6).toString("hex")}`;
  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database "${name}"`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const { db, close } = createDb(url.toString());
  await runMigrations(db);
  return {
    url: url.toString(),
    db,
    async drop() {
      await close();
      await admin.unsafe(`drop database if exists "${name}" with (force)`);
      await admin.end();
    },
  };
}

/** The test database server from env, or undefined to skip. CI sets REQUIRE_DATABASE=1 so a missing one fails instead. */
export function testDatabaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (process.env.REQUIRE_DATABASE === "1" && !url) {
    throw new Error("REQUIRE_DATABASE=1 but DATABASE_URL is not set");
  }
  return url;
}
