import { ownerDb } from "@/lib/server/db";
import { freshness } from "@/lib/server/plaid/status";
import { withAuth } from "@/lib/server/session";

/** What's changed, in one stamp, and which logins are still pulling their history: the screens poll it to stay current (L1). Yours only. */
export const GET = withAuth(async (_req, { user }) => Response.json(await freshness(ownerDb(), user.id), { headers: { "cache-control": "no-store" } }));
