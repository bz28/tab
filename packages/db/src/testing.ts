import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { createDb } from "./client";
import { runMigrations } from "./migrate";

/**
 * A non-superuser owner like Neon's (neondb_owner): it may create roles and,
 * like Neon's, it bypasses row-level security itself. So every test proves the
 * wall holds because user work runs as tab_app, not because the owner is
 * weak. A fake, test-only login.
 */
const TEST_OWNER = "tab_test_owner";

/**
 * A fresh, migrated database for one test file, dropped afterwards. Test files
 * (and packages) run in parallel against one server, so each gets its own.
 *
 * `serverUrl` is DATABASE_URL, whose user must be a superuser (CI's and the
 * README's docker Postgres are). The database is owned and migrated by a
 * NON-superuser role, as in production: a superuser skips row-level security,
 * so tests run as one would pass whatever the policies say.
 */
export async function createTestDatabase(serverUrl: string) {
  const name = `tab_t_${randomBytes(6).toString("hex")}`;
  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  // Roles are shared across databases and test files run at once, so make them
  // in one transaction-level advisory lock.
  await admin.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('tab_test_roles'))`;
    const [owner] = await tx`select 1 from pg_roles where rolname = ${TEST_OWNER}`;
    if (!owner) await tx.unsafe(`create role ${TEST_OWNER} login password '${TEST_OWNER}' nosuperuser createrole bypassrls`);
    // A role made before the owner was Neon-like gets the same attributes.
    else await tx.unsafe(`alter role ${TEST_OWNER} nosuperuser createrole bypassrls`);
    const [app] = await tx`select 1 from pg_roles where rolname = 'tab_app'`;
    if (!app) await tx.unsafe(`create role tab_app nologin nosuperuser nobypassrls noinherit`);
    // In production the owner creates tab_app and so administers it; here it may already exist.
    await tx.unsafe(`grant tab_app to ${TEST_OWNER} with admin option`);
  });
  await admin.unsafe(`create database "${name}" owner ${TEST_OWNER}`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  url.username = TEST_OWNER;
  url.password = TEST_OWNER;
  let sent = 0;
  const { db, close } = createDb(url.toString(), { onQuery: () => void sent++ });
  await runMigrations(db);
  return {
    url: url.toString(),
    db,
    /** How many statements this database's connection has sent so far: a test compares two readings to count a call's round trips. */
    queries: () => sent,
    async drop() {
      await close();
      await admin.unsafe(`drop database if exists "${name}" with (force)`);
      await admin.end();
    },
  };
}

/**
 * The test database server, or undefined to skip. Pass the env variable you
 * mean (an empty string counts as none). CI sets REQUIRE_DATABASE=1 so a
 * missing one fails instead.
 */
export function testDatabaseUrl(url: string | undefined): string | undefined {
  const found = url || undefined;
  if (process.env.REQUIRE_DATABASE === "1" && !found) {
    throw new Error("REQUIRE_DATABASE=1 but no test database URL is set");
  }
  return found;
}
