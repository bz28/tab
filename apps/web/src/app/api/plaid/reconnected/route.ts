import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { reconnected } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/** You signed in to a bank again through Plaid's window (E9): back to syncing. */
export const POST = withAuth(async (req, { user }) => {
  const { itemId } = await readBody(req);
  if (!isUuid(itemId) || !(await reconnected(plaidDeps(), user.id, itemId))) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
});
