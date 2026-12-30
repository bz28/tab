import { createHash, timingSafeEqual } from "node:crypto";

import { plaidDeps } from "@/lib/server/plaid/deps";
import { syncAll } from "@/lib/server/plaid/items";

/** Hobby's most with Fluid compute (on in vercel.json): 300 seconds. A sync takes about a second; each Plaid call may take 30. */
export const maxDuration = 300;

/**
 * The daily safety sync, in case a ping was missed. Vercel Cron calls it once a
 * day (apps/web/vercel.json) with GET and `Authorization: Bearer <CRON_SECRET>`;
 * another scheduler may POST the same. Public (a scheduler can't sign in), so
 * the secret is the wall; without CRON_SECRET set, it refuses everyone.
 * It answers with what each login did (Tab's ids, counts and Plaid's error
 * codes only), and with 500 when any login failed, so Vercel's cron log shows
 * a failed run instead of a quiet one.
 */
export async function GET(req: Request) {
  if (!hasSecret(req.headers.get("authorization"), process.env.CRON_SECRET)) return Response.json({ error: "Not allowed" }, { status: 401 });
  const run = await syncAll(plaidDeps());
  return Response.json(run, { status: run.failed > 0 ? 500 : 200 });
}

export const POST = GET;

/** Exactly `Bearer <secret>`, as Vercel sends it. */
function hasSecret(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  // Compare digests, so the check takes the same time whatever the length.
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
