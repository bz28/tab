import { after } from "next/server";

import { plaidDeps } from "@/lib/server/plaid/deps";
import { itemForPlaidId, markLoginRequired, syncQuietly } from "@/lib/server/plaid/items";
import { log } from "@/lib/server/plaid/log";
import { isFromPlaid, keyCache, webhookAction } from "@/lib/server/plaid/webhook";

/** Plaid's signing keys, kept for the life of the server (see keyCache). */
const keys = keyCache();

/**
 * Plaid's "new data" ping. Public (Plaid can't sign in), so the signature is
 * the wall: an unsigned or badly signed ping is refused before anything else
 * happens (F3). A real one answers at once and syncs after the reply.
 */
export async function POST(req: Request) {
  const body = await req.text();
  const deps = plaidDeps();
  const getKey = (kid: string) => keys(kid, (id) => deps.plaid.webhookKey(id));
  if (!(await isFromPlaid(body, req.headers.get("plaid-verification"), getKey, Math.floor(Date.now() / 1000)))) {
    log("webhook.refused");
    return Response.json({ error: "Not signed by Plaid" }, { status: 401 });
  }
  const action = webhookAction(body);
  if (action.kind === "none") return Response.json({ ok: true });
  const item = await itemForPlaidId(deps, action.plaidItemId);
  if (!item) return Response.json({ ok: true });
  if (action.kind === "login_required") await markLoginRequired(deps, item);
  else after(() => syncQuietly(deps, item.id));
  return Response.json({ ok: true });
}
