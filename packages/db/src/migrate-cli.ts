import { createDb } from "./client";
import { runMigrations } from "./migrate";

// pnpm --filter @tab/db db:migrate (reads DATABASE_URL from env).
const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  await runMigrations(db);
  console.log("Migrations applied.");
} finally {
  await close();
}
