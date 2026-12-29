import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { linkToken } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/** A one-time token that opens Plaid's window: `{}` to connect a bank, `{ itemId }` to sign in to one again (E9). */
export const POST = withAuth(async (req, { user }) => {
  const { itemId } = await readBody(req);
  if (itemId !== undefined && !isUuid(itemId)) return Response.json({ error: "Not found" }, { status: 404 });
  const token = await linkToken(plaidDeps(), user.id, itemId);
  if (!token) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ linkToken: token });
});
