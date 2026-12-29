import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";

export type SignedInUser = { id: string; name: string; email: string };

async function userFrom(requestHeaders: Headers): Promise<SignedInUser | null> {
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}

/** The signed-in user for a page or layout, or off to /sign-in. */
export async function requireUser(): Promise<SignedInUser> {
  const user = await userFrom(await headers());
  if (!user) redirect("/sign-in");
  return user;
}

/** The signed-in user, or null (for pages that show either way, like /sign-in). */
export async function currentUser(): Promise<SignedInUser | null> {
  return userFrom(await headers());
}

/**
 * Wraps every API route handler: signed out gets 401 and the handler never
 * runs. The route sweep test (I5) checks every route under app/api uses it.
 */
export function withAuth<Ctx>(handler: (req: Request, ctx: Ctx & { user: SignedInUser }) => Promise<Response>) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    const user = await userFrom(req.headers);
    if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
    return handler(req, { ...ctx, user });
  };
}

/**
 * Wraps every server action: signed out throws before the action runs. Use as
 * `export const doThing = authedAction(async (user, ...args) => ...)` in a
 * "use server" file; the sweep test (I5) checks every action does.
 */
export function authedAction<Args extends unknown[], R>(action: (user: SignedInUser, ...args: Args) => Promise<R>) {
  return async (...args: Args): Promise<R> => {
    const user = await userFrom(await headers());
    if (!user) throw new Error("Sign in first");
    return action(user, ...args);
  };
}
