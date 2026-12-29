import { plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { connect } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/** Plaid's window hands back a one-time public token; the server swaps it and keeps the access token, encrypted (F2). The reply never holds it. */
export const POST = withAuth(async (req, { user }) => {
  const { publicToken } = await readBody(req);
  if (typeof publicToken !== "string" || !publicToken.startsWith("public-")) return Response.json({ error: "Bad request" }, { status: 400 });
  const result = await connect(plaidDeps(), user.id, publicToken);
  if ("duplicate" in result) {
    const error =
      result.duplicate === "connected"
        ? `${result.name} is connected already.`
        : `You kept ${result.name}'s history when you disconnected it. Delete that history first, or every row would count twice.`;
    return Response.json({ error }, { status: 409 });
  }
  return Response.json({ itemId: result.itemId });
});
