import { createHash, timingSafeEqual } from "node:crypto";

import { plaidDeps } from "@/lib/server/plaid/deps";
import { syncAll } from "@/lib/server/plaid/items";

/**
 * The daily safety sync, in case a ping was missed: a scheduler calls it with
 * `Authorization: Bearer <CRON_SECRET>`. Public (a scheduler can't sign in), so
 * the secret is the wall; without CRON_SECRET set, it refuses everyone.
 */
export async function POST(req: Request) {
  if (!hasSecret(req.headers.get("authorization"), process.env.CRON_SECRET)) return Response.json({ error: "Not allowed" }, { status: 401 });
  return Response.json(await syncAll(plaidDeps()));
}

function hasSecret(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  // Compare digests, so the check takes the same time whatever the length.
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
