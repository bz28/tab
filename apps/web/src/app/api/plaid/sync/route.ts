import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { syncNow } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/**
 * Sync now and Retry on the Accounts screen: sync one of your logins now (L2, M8), at most once a minute
 * per login (429 with the seconds to wait). Not yours, or disconnected: 404. A sync that fails: 502, and
 * `retrying` says whether Tab tries again on its own (the login keeps why, for Accounts). Only counts and a status go back.
 */
export const POST = withAuth(async (req, { user }) => {
  const { itemId } = await readBody(req);
  const result = isUuid(itemId) ? await syncNow(plaidDeps(), user.id, itemId) : null;
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  switch (result.status) {
    case "ok":
      return Response.json({ ok: true, added: result.added });
    case "wait":
      return Response.json({ ok: false, wait: result.seconds }, { status: 429, headers: { "retry-after": String(result.seconds) } });
    case "login_required":
      return Response.json({ ok: false, reconnect: true }, { status: 409 });
    case "failed":
      return Response.json({ ok: false, retrying: result.retrying }, { status: 502 });
  }
});
