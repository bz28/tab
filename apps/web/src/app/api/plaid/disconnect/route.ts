import { isUuid, plaidDeps, readBody } from "@/lib/server/plaid/deps";
import { disconnect } from "@/lib/server/plaid/items";
import { withAuth } from "@/lib/server/session";

/** Disconnect a bank (F4, L10): `{ itemId, history: "keep" | "delete" }`. Always works; Plaid's access is revoked now, or (Plaid down) by the daily sync's retry. */
export const POST = withAuth(async (req, { user }) => {
  const { itemId, history } = await readBody(req);
  if (history !== "keep" && history !== "delete") return Response.json({ error: "Bad request" }, { status: 400 });
  if (!isUuid(itemId) || !(await disconnect(plaidDeps(), user.id, itemId, history))) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
});
