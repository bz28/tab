import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { linkToken } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/**
 * A one-time token that opens Plaid's window: `{}` to connect a bank, `{ itemId }` to sign in to one again (E9).
 * A login whose saved access Tab can't read can't be reopened: 409, in words (and the login now says so on Accounts).
 */
export const POST = withAuth(async (req, { user }) => {
  const { itemId } = await readBody(req);
  if (itemId !== undefined && !isUuid(itemId)) return Response.json({ error: "Not found" }, { status: 404 });
  const token = await linkToken(plaidDeps(), user.id, itemId);
  if (!token) return Response.json({ error: "Not found" }, { status: 404 });
  if (token === "unreadable") return Response.json({ error: "Tab can't reopen this login. Disconnect it, then connect the bank again." }, { status: 409 });
  return Response.json({ linkToken: token });
});
