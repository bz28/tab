/**
 * A bank login's state, worked out in one place from what's stored on it
 * (docs/decisions/2026-12-30_login_state.md). Accounts, Home's banner, Sync
 * now and the daily sync all read it from here. Pure: the caller passes the
 * time, so the server renders it and the phone shows exactly that.
 */

/** Tab's own codes, kept in sync_error beside Plaid's. */
export const TOKEN_UNREADABLE = "TOKEN_UNREADABLE";
/** Anything that isn't a Plaid error (saving what came in failed, say). */
export const UNKNOWN = "UNKNOWN";

/**
 * What a sync error means for you, decided once, here:
 * - temporary: Plaid, the bank or the network had a moment; Tab tries again on its own (and Retry tries now).
 * - needsYou: only you can fix it, by signing in to the bank again through Plaid's window (Reconnect, Plaid's update mode).
 * - permanent: this login can't sync again (Tab can't read its saved key, or Plaid no longer has it); disconnect it.
 */
export type ErrorKind = "temporary" | "needsYou" | "permanent";

/** Plaid's codes that a sign-in through Plaid's window fixes (update mode). */
const NEEDS_YOU = new Set([
  "ITEM_LOGIN_REQUIRED",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "INVALID_SEND_METHOD",
  "INSUFFICIENT_CREDENTIALS",
  "ITEM_LOCKED",
  "USER_SETUP_REQUIRED",
  "USER_INPUT_TIMEOUT",
  "ACCESS_NOT_GRANTED",
  "ADDITIONAL_CONSENT_REQUIRED",
  "PASSWORD_RESET_REQUIRED",
  "NO_ACCOUNTS",
]);

/** Codes no retry and no sign-in can fix: the login is gone, or Tab can't use it. */
const PERMANENT = new Set([
  TOKEN_UNREADABLE,
  "ITEM_NOT_FOUND",
  "INVALID_ACCESS_TOKEN",
  "ITEM_NOT_SUPPORTED",
  "MFA_NOT_SUPPORTED",
  "INSTITUTION_NO_LONGER_SUPPORTED",
  "USER_PERMISSION_REVOKED",
  "ITEM_CONCURRENTLY_DELETED",
]);

/** Anything not named above is temporary: a 5xx, a rate limit, a timeout, the bank being down, or a code Tab hasn't met. */
export function errorKind(code: string): ErrorKind {
  if (NEEDS_YOU.has(code)) return "needsYou";
  if (PERMANENT.has(code)) return "permanent";
  return "temporary";
}

/** Why a sync stopped, in a sentence a person understands. Never the code itself. */
export function errorWords(code: string, bank: string): string {
  switch (code) {
    case TOKEN_UNREADABLE:
      return "Tab can't read its saved access to this login any more. Disconnect it, then connect the bank again.";
    case "ITEM_NOT_FOUND":
    case "INVALID_ACCESS_TOKEN":
    case "ITEM_CONCURRENTLY_DELETED":
      return "Plaid no longer has this login. Disconnect it, then connect the bank again.";
    case "USER_PERMISSION_REVOKED":
      return `Access for Tab was turned off at ${bank}. Disconnect it, then connect the bank again.`;
    case "ITEM_LOCKED":
      return `${bank} locked this login after too many tries. Unlock it at ${bank}, then reconnect.`;
    case "RATE_LIMIT_EXCEEDED":
      return "Plaid asked Tab to slow down. Tab tries again on its own.";
    case "INSTITUTION_DOWN":
    case "INSTITUTION_NOT_RESPONDING":
    case "INSTITUTION_NOT_AVAILABLE":
    case "PLANNED_MAINTENANCE":
      return `${bank} isn't answering Plaid right now. Tab tries again on its own.`;
    case "TIMEOUT":
    case "NETWORK":
      return "Tab couldn't reach Plaid. It tries again on its own.";
    case UNKNOWN:
      return "Tab couldn't save what came in. It tries again on its own.";
  }
  switch (errorKind(code)) {
    case "needsYou":
      return `${bank} wants you to sign in again through Plaid. Nothing is lost meanwhile.`;
    case "permanent":
      return "Plaid can't sync this login any more. Disconnect it, then connect the bank again.";
    case "temporary":
      return "Plaid had a problem on its side. Tab tries again on its own.";
  }
}

/** What's stored on a login (plaid_items) that its state comes from. */
export interface StoredLogin {
  disconnectedAt: Date | null;
  syncError: string | null;
  syncErrorAt: Date | null;
  syncingSince: Date | null;
  historyStatus: "pulling" | "recent" | "complete";
  lastSyncedAt: Date | null;
}

/** A sync that started longer ago than this died without ending (a crash, a timeout): it's ignored. The daily sync's limit is 300 seconds. */
export const SYNCING_FOR_AT_MOST_MS = 5 * 60_000;
/** "Up to date" means a sync worked within this long: the daily sync, with an hour's slack for when it runs. */
export const UP_TO_DATE_FOR_MS = 25 * 60 * 60_000;

/** A login's state. Each one stays until a later sync changes it: only a sync that works clears a failure. */
export type LoginState =
  /** Synced fine; `upToDate` only if that was within the last day. */
  | { kind: "ok"; upToDate: boolean }
  /** Plaid's first pull of the history is still coming in (normal for the first minutes, never an error). */
  | { kind: "pulling" }
  /** A sync is running now. */
  | { kind: "syncing" }
  /** The bank needs you to sign in again (Reconnect). */
  | { kind: "signInAgain"; code: string }
  /** The last sync failed: `retrying` when it's temporary (Tab tries again), else this login can't sync again. */
  | { kind: "failed"; retrying: boolean; code: string; at: Date }
  /** You disconnected it; its history may be kept. */
  | { kind: "disconnected" };

export function loginState(login: StoredLogin, now: Date): LoginState {
  if (login.disconnectedAt) return { kind: "disconnected" };
  const syncing = login.syncingSince !== null && now.getTime() - login.syncingSince.getTime() < SYNCING_FOR_AT_MOST_MS;
  if (login.syncError) {
    const at = login.syncErrorAt ?? now;
    const kind = errorKind(login.syncError);
    if (kind === "needsYou") return { kind: "signInAgain", code: login.syncError };
    if (kind === "permanent") return { kind: "failed", retrying: false, code: login.syncError, at };
    if (syncing) return { kind: "syncing" };
    return { kind: "failed", retrying: true, code: login.syncError, at };
  }
  if (login.historyStatus !== "complete") return { kind: "pulling" };
  if (syncing) return { kind: "syncing" };
  const upToDate = login.lastSyncedAt !== null && now.getTime() - login.lastSyncedAt.getTime() < UP_TO_DATE_FOR_MS;
  return { kind: "ok", upToDate };
}

/** Whether the daily sync should try this login: not one waiting on you, and not one that can't sync again. */
export const worthSyncing = (syncError: string | null) => syncError === null || errorKind(syncError) === "temporary";
