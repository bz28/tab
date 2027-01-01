import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { loginsFor } from "@/lib/server/plaid/accounts";
import { syncNow } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/**
 * Sync now and Retry on the Accounts screen: sync one of your logins now (L2, M8), at most once a minute
 * per login (429 with the seconds to wait). Not yours, or disconnected: 404. A sync that fails: 502, and
 * `retrying` says whether Tab tries again on its own (the login keeps why, for Accounts). Each answer
 * carries `login`, the login as Accounts shows it right after (loginsFor), so Sync now's words come from
 * the same state as its row. Only counts, words and a status go back.
 */
export const POST = withAuth(async (req, { user }) => {
  const { itemId } = await readBody(req);
  const notFound = () => Response.json({ error: "Not found" }, { status: 404 });
  if (!isUuid(itemId)) return notFound();
  const deps = plaidDeps();
  const result = await syncNow(deps, user.id, itemId);
  if (!result) return notFound();
  const [login] = await loginsFor(deps.db, user.id, new Date(), itemId);
  switch (result.status) {
    case "ok":
      return Response.json({ ok: true, added: result.added, login });
    case "wait":
      return Response.json({ ok: false, wait: result.seconds, login }, { status: 429, headers: { "retry-after": String(result.seconds) } });
    case "login_required":
      return Response.json({ ok: false, reconnect: true, login }, { status: 409 });
    case "failed":
      return Response.json({ ok: false, retrying: result.retrying, login }, { status: 502 });
  }
});
