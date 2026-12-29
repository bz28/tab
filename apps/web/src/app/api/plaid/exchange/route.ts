import { plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { connect } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/** Plaid's window hands back a one-time public token; the server swaps it and keeps the access token, encrypted (F2). The reply never holds it. */
export const POST = withAuth(async (req, { user }) => {
  const { publicToken } = await readBody(req);
  if (typeof publicToken !== "string" || !publicToken.startsWith("public-")) return Response.json({ error: "Bad request" }, { status: 400 });
  const { itemId } = await connect(plaidDeps(), user.id, publicToken);
  return Response.json({ itemId });
});
