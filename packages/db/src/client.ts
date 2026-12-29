import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Opens a database connection from a connection string. The caller passes
 * the URL (from env on the server), so nothing here reads secrets itself and
 * nothing logs the URL.
 */
export function createDb(databaseUrl: string) {
  if (!databaseUrl) {
    throw new Error("createDb: DATABASE_URL is empty");
  }
  const sql = postgres(databaseUrl, { max: 5 });
  return { db: drizzle(sql, { schema }), close: () => sql.end() };
}

export type Db = ReturnType<typeof createDb>["db"];
