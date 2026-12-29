import { schema } from "@tab/db";
import { asUser } from "@/lib/server/db";
import { withAuth } from "@/lib/server/session";

/** The signed-in user's name and email, read through row-level security. */
export const GET = withAuth(async (_req, { user }) => {
  const [me] = await asUser(user.id, (tx) => tx.select({ name: schema.users.name, email: schema.users.email }).from(schema.users));
  return Response.json(me ?? null);
});
