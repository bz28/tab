import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { Db } from "./client";

/** The committed migrations (drizzle/), generated from src/schema plus the hand-written RLS migration. */
export const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

export function runMigrations(db: Db) {
  return migrate(db, { migrationsFolder });
}
