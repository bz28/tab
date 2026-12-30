import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { syncNow } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/** Retry on the Accounts screen: sync one of your logins now (L2). Not yours, or disconnected: 404. */
export const POST = withAuth(async (req, { user }) => {
  const { itemId } = await readBody(req);
  const result = isUuid(itemId) ? await syncNow(plaidDeps(), user.id, itemId) : null;
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: result === "ok" }, { status: result === "ok" ? 200 : 502 });
});
