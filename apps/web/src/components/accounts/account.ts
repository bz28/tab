export type AccountKind = "checking" | "card" | "venmo";

/**
 * Its bank login's state, as Accounts shows it: lib/plaid/login-state.ts's
 * LoginState, with the times and the reason already in words (on the server,
 * so the phone shows exactly what was rendered). Never an error code.
 */
export type AccountState =
  /** Synced fine; "Up to date" only if that was within the last day. */
  | { kind: "ok"; upToDate: boolean }
  /** Plaid's first pull of the history is still coming in. */
  | { kind: "pulling" }
  /** A sync is running now ("Checking now…"). */
  | { kind: "syncing" }
  /** The bank needs you to sign in again: Reconnect. */
  | { kind: "signInAgain"; why: string }
  /** The last sync failed, `why` in words: `retrying` (Retry, and Tab tries again on its own), or it can't sync again (Disconnect). */
  | { kind: "failed"; retrying: boolean; why: string; tried: string }
  /** No longer syncing, its history kept. */
  | { kind: "disconnected" };

/** An account as the Accounts screen shows it. Nothing here is secret: no token, no Plaid id, no error code, only the last four digits. */
export type AccountView = {
  id: string;
  /** Tab's id for the bank login it's part of: disconnecting or reconnecting acts on the whole login. */
  itemId: string;
  /** Rows from this account Tab couldn't read (kept out of every total), each in a sentence. */
  attention: string[];
  /** The other accounts on the same login ("Chase Sapphire ··4821"), which disconnect with it. */
  sameLogin: string[];
  name: string;
  mask: string | null;
  kind: AccountKind;
  state: AccountState;
  /** When its login last synced fine (or connected, before any), already formatted, e.g. "Dec 28, 10:52 PM". */
  lastSynced: string;
  /** The bank's name, for "Pulling your Chase history…". */
  institution: string;
  /** This account's payments in Tab so far (its current rows). */
  payments: number;
};

/** "Chase Checking ··0193", or just "Venmo" when there's no mask. */
export function displayName(account: Pick<AccountView, "name" | "mask">) {
  return account.mask ? `${account.name} ··${account.mask}` : account.name;
}
