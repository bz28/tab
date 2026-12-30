import { createDb } from "./client";
import { deployMigration } from "./deploy";
import { runMigrations } from "./migrate";

// pnpm --filter @tab/db db:deploy [--vercel]: the deploy's migration step (src/deploy.ts says when it runs).
// It names the env variable it used, never the URL.
const plan = deployMigration(process.env, process.argv.includes("--vercel"));
if (!plan.run) {
  console.log(`db:deploy: skipped (${plan.why}).`);
} else {
  const { db, close } = createDb(plan.url);
  try {
    await runMigrations(db);
    console.log(`db:deploy: migrations applied (through ${plan.from}).`);
  } finally {
    await close();
  }
}
