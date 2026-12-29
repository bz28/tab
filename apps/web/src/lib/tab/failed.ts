import type { ChangeResult } from "@/lib/server/labels/write-path";

/**
 * Why an action failed, in words. A production build hides a server error's
 * message, so a signed-out session is told apart by asking for the session.
 */
export async function failed(): Promise<ChangeResult> {
  const session: unknown = await fetch("/api/auth/get-session", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : undefined))
    .catch(() => undefined);
  return { ok: false, error: session === null ? "Sign in again to save that" : "That couldn't be saved. Try again" };
}
