/**
 * The demo: the production build of Tab on the made-up December.
 *
 *   pnpm --filter @tab/web demo            (build, then serve on PORT, default 3000)
 *   pnpm --filter @tab/web demo --no-build (serve the last build)
 *
 * It applies the migrations, builds the app (`next build`), starts it
 * (`next start`), and while it runs gives every account that has no rows yet
 * the made-up December, the same month and labels `seed:december` loads. So
 * you sign up with the invite code and land on December. Fake data only;
 * how to click through is in docs/demo.md.
 *
 * Needs DATABASE_URL, AUTH_SECRET, AUTH_URL (where the demo is opened, for
 * passkeys), SIGNUP_CODE and PLAID_TOKEN_KEY, from env or apps/web/.env.local.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

import { createDb, schema as s } from "@tab/db";
import { runMigrations } from "@tab/db/migrate";
import { sql } from "drizzle-orm";

import { labelDecember, loadDecember } from "@/lib/server/labels/december";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const needed = ["DATABASE_URL", "AUTH_SECRET", "AUTH_URL", "SIGNUP_CODE", "PLAID_TOKEN_KEY"];
const missing = needed.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`demo: set ${missing.join(", ")} (see .env.example)`);
  process.exit(1);
}
const port = process.env.PORT ?? "3000";
/** How often new accounts are checked for, in ms. */
const EVERY = 2_000;

/** Runs a command to the end, failing the demo if it fails. */
function run(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} exited ${code}`))));
  });
}

const { db, close } = createDb(process.env.DATABASE_URL ?? "");
await runMigrations(db);
if (!process.argv.includes("--no-build")) await run("pnpm", ["exec", "next", "build"]);

const server = spawn("pnpm", ["exec", "next", "start", "--port", port], { stdio: "inherit" });
console.log(`demo: Tab on ${process.env.AUTH_URL} (port ${port}); new accounts get the made-up December`);

/** Every account with no rows yet gets the made-up December, once. */
async function loadNewAccounts() {
  const empty = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(sql`not exists (select 1 from ${s.transactions} where ${s.transactions.userId} = ${s.users.id})`);
  for (const user of empty) {
    await labelDecember(db, user.id, await loadDecember(db, user.id));
    console.log("demo: loaded the made-up December into a new account");
  }
}

let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  server.kill("SIGTERM");
  await close();
  process.exit(code);
}
server.on("exit", (code) => void stop(code ?? 0));
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));

// One check at a time, so an account is never loaded twice.
while (!stopping) {
  await loadNewAccounts().catch((error: unknown) => console.error("demo: couldn't load December:", error));
  await new Promise((resolve) => setTimeout(resolve, EVERY));
}
