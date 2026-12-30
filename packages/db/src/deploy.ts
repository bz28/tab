/**
 * What a deploy's build does about migrations (apps/web/vercel.json runs
 * `db:deploy` before `next build`). Pure, so the rule is tested.
 *
 * - Production migrates, through Neon's direct (unpooled) URL when there is
 *   one: migrations hold one long transaction, which a pooler in transaction
 *   mode isn't meant for. No database URL fails the build, so a deploy never
 *   ships code ahead of its tables.
 * - A Vercel preview or development build doesn't: a branch's unmerged
 *   migration must never reach the production database (docs/deploy.md).
 * - Vercel's build command passes `--vercel` (onVercel), so there it migrates
 *   only when VERCEL_ENV is exactly `production`: with VERCEL_ENV missing
 *   (system variables not exposed) it refuses, never guesses.
 * - Elsewhere (no `--vercel`) it migrates, like `db:migrate`.
 *
 * Running it again changes nothing: Drizzle applies only migrations it hasn't
 * recorded in `drizzle.__drizzle_migrations`.
 */
export type DeployMigration = { run: true; url: string; from: "DATABASE_URL_UNPOOLED" | "DATABASE_URL" } | { run: false; why: string };

export function deployMigration(env: Record<string, string | undefined>, onVercel = false): DeployMigration {
  const target = env.VERCEL_ENV;
  // On Vercel without VERCEL_ENV, a preview can't be told from production: refuse rather than guess.
  if (onVercel && !target) throw new Error("db:deploy: VERCEL_ENV is missing; turn on Automatically expose System Environment Variables (docs/deploy.md)");
  if (target && target !== "production") return { run: false, why: `a Vercel ${target} build doesn't migrate; only production does` };
  if (env.DATABASE_URL_UNPOOLED) return { run: true, url: env.DATABASE_URL_UNPOOLED, from: "DATABASE_URL_UNPOOLED" };
  if (env.DATABASE_URL) return { run: true, url: env.DATABASE_URL, from: "DATABASE_URL" };
  throw new Error("db:deploy: set DATABASE_URL (and Neon's DATABASE_URL_UNPOOLED) for production builds; see docs/deploy.md");
}
