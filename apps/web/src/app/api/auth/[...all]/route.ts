import { getAuth } from "@/lib/server/auth";

/**
 * Better Auth's endpoints (sign in, sign up, sign out, passkeys). The only API
 * route that answers signed-out requests, because signing in starts here;
 * Better Auth itself refuses its own signed-in-only endpoints (I5 checks).
 */
export function GET(req: Request) {
  return getAuth().handler(req);
}

export function POST(req: Request) {
  return getAuth().handler(req);
}
