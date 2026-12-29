import { after } from "next/server";

import type { WebhookKey } from "@/lib/server/plaid/api";
import { plaidDeps } from "@/lib/server/plaid/deps";
import { itemForPlaidId, markLoginRequired, syncQuietly } from "@/lib/server/plaid/items";
import { log } from "@/lib/server/plaid/log";
import { isFromPlaid, webhookAction } from "@/lib/server/plaid/webhook";

/** Plaid's signing keys by key id, kept for the life of the server (Plaid asks callers to cache them). */
const keys = new Map<string, WebhookKey>();

/**
 * Plaid's "new data" ping. Public (Plaid can't sign in), so the signature is
 * the wall: an unsigned or badly signed ping is refused before anything else
 * happens (F3). A real one answers at once and syncs after the reply.
 */
export async function POST(req: Request) {
  const body = await req.text();
  const deps = plaidDeps();
  const getKey = async (kid: string) => {
    const cached = keys.get(kid);
    if (cached) return cached;
    const key = await deps.plaid.webhookKey(kid);
    keys.set(kid, key);
    return key;
  };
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
