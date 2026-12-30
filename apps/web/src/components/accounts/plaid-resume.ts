/**
 * OAuth banks (Chase, and most big ones) take you to their own site to sign
 * in, then send you back to Tab's Accounts screen with `?oauth_state_id=…`.
 * Plaid's window must then open again with the same link token and the
 * address you came back to (Plaid's "receivedRedirectUri"). So the token is
 * kept in this browser while the window is open, and dropped once it closes.
 * It's the one-time token for Plaid's window, never an access token (F2).
 */
export const SAVED_KEY = "tab.plaid-window";

/** What the open window was for: a new bank, or signing in again to one (itemId). */
export type SavedWindow = { token: string; itemId?: string };

export type Resume = { kind: "none" } | { kind: "lost" } | { kind: "resume"; token: string; itemId?: string; receivedRedirectUri: string };

/** Whether this visit to Accounts is a bank sending you back, and with what. */
export function oauthResume(href: string, saved: string | null): Resume {
  if (!new URL(href).searchParams.get("oauth_state_id")) return { kind: "none" };
  const window = parseSaved(saved);
  if (!window) return { kind: "lost" };
  return { kind: "resume", ...window, receivedRedirectUri: href };
}

function parseSaved(saved: string | null): SavedWindow | null {
  try {
    const v = JSON.parse(saved ?? "") as Partial<SavedWindow> | null;
    if (!v || typeof v.token !== "string" || !v.token) return null;
    return typeof v.itemId === "string" ? { token: v.token, itemId: v.itemId } : { token: v.token };
  } catch {
    return null;
  }
}
