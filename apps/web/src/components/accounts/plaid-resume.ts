/**
 * OAuth banks (Chase, and most big ones) take you to their own site to sign
 * in, then send you back to Tab's Accounts screen with `?oauth_state_id=…`.
 * Plaid's window must then open again with the same link token and the
 * address you came back to (Plaid's "receivedRedirectUri"). So the token is
 * kept in this browser while the window is open, and dropped once it closes.
 * It's the one-time token for Plaid's window, never an access token (F2).
 */
export const SAVED_KEY = "tab.plaid-window";

/** What the open window was for: a new bank, or signing in again for the account you tapped Reconnect on. */
export type SavedWindow = { token: string; accountId?: string };

export type Resume = { kind: "none" } | { kind: "lost" } | { kind: "resume"; token: string; accountId?: string; receivedRedirectUri: string };

/**
 * Whether this visit to Accounts is a bank sending you back, and with what.
 * A reconnect whose account is gone (deleted in another tab meanwhile) is
 * lost too: it must never finish as a brand-new bank.
 */
export function oauthResume(href: string, saved: string | null, accountIds: string[]): Resume {
  if (!new URL(href).searchParams.get("oauth_state_id")) return { kind: "none" };
  const window = parseSaved(saved);
  if (!window || (window.accountId !== undefined && !accountIds.includes(window.accountId))) return { kind: "lost" };
  return { kind: "resume", ...window, receivedRedirectUri: href };
}

function parseSaved(saved: string | null): SavedWindow | null {
  try {
    const v = JSON.parse(saved ?? "") as Partial<SavedWindow> | null;
    if (!v || typeof v.token !== "string" || !v.token) return null;
    if (v.accountId === undefined) return { token: v.token };
    return typeof v.accountId === "string" ? { token: v.token, accountId: v.accountId } : null;
  } catch {
    return null;
  }
}
