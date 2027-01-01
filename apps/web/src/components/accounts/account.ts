export type AccountKind = "checking" | "card" | "venmo";

/**
 * A bank login's state, as Accounts shows it: lib/plaid/login-state.ts's
 * LoginState, with the times and the reason already in words (on the server,
 * so the phone shows exactly what was rendered). Never an error code.
 */
export type LoginStatus =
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

/** One account on a login, as the Accounts screen shows it. Nothing here is secret: no token, no Plaid id, only the last four digits. */
export type AccountView = {
  id: string;
  name: string;
  mask: string | null;
  kind: AccountKind;
  /** This account's payments in Tab so far (its current rows). */
  payments: number;
  /** Rows from this account Tab couldn't read (kept out of every total), each in a sentence. */
  attention: string[];
};

/**
 * A bank login (one Plaid item) and its accounts: what syncs, signs in again
 * and disconnects together, so Accounts shows its state and its action once.
 * Nothing here is secret: no token, no Plaid id, no error code.
 */
export type LoginView = {
  /** Tab's id for the login: Sync now, Retry, Reconnect and Disconnect act on it. */
  itemId: string;
  /** The bank's name ("Chase"). */
  bank: string;
  /**
   * What the screen calls the login (its heading, its buttons, Sync now's words): the bank's name, or with
   * its first account's last four ("Chase ··0193") when another of your logins is at the same bank.
   */
  name: string;
  status: LoginStatus;
  /** When it last synced fine (or connected, before any), already formatted, e.g. "Dec 28, 10:52 PM". */
  lastSynced: string;
  accounts: AccountView[];
};

/** "Chase Checking ··0193", or just "Venmo" when there's no mask. */
export function displayName(account: Pick<AccountView, "name" | "mask">) {
  return account.mask ? `${account.name} ··${account.mask}` : account.name;
}

/** "Chase Checking ··0193 and Chase Sapphire ··4821": a login's accounts, as a list in words. */
export function accountNames(login: Pick<LoginView, "accounts">) {
  const names = login.accounts.map(displayName);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

/** Its payments so far, all its accounts together. */
export const loginPayments = (login: Pick<LoginView, "accounts">) => login.accounts.reduce((n, a) => n + a.payments, 0);
