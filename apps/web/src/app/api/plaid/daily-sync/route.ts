import { createHash, timingSafeEqual } from "node:crypto";

import { plaidDeps } from "@/lib/server/plaid/deps";
import { syncAll } from "@/lib/server/plaid/items";

/** Vercel's Hobby plan caps a function at 60 seconds; the sync gets all of it. */
export const maxDuration = 60;

/**
 * The daily safety sync, in case a ping was missed. Vercel Cron calls it once a
 * day (apps/web/vercel.json) with GET and `Authorization: Bearer <CRON_SECRET>`;
 * another scheduler may POST the same. Public (a scheduler can't sign in), so
 * the secret is the wall; without CRON_SECRET set, it refuses everyone.
 */
export async function GET(req: Request) {
  if (!hasSecret(req.headers.get("authorization"), process.env.CRON_SECRET)) return Response.json({ error: "Not allowed" }, { status: 401 });
  return Response.json(await syncAll(plaidDeps()));
}

export const POST = GET;

/** Exactly `Bearer <secret>`, as Vercel sends it. */
function hasSecret(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  // Compare digests, so the check takes the same time whatever the length.
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
