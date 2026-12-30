export type AccountKind = "checking" | "card" | "venmo";

/** An account as the Accounts screen shows it. Nothing here is secret: no token, no Plaid id, only the last four digits. */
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
  /** "disconnected": no longer syncing, its history kept. */
  status: "connected" | "reconnect" | "disconnected";
  /** Already formatted, e.g. "Dec 28, 10:52 PM". */
  lastSynced: string;
  /** Its bank login's sync, as Accounts shows it (L2). */
  sync: {
    /** The bank's name, for "Pulling your Chase history…". */
    institution: string;
    /** Plaid's first pull of the login's history: nothing yet, the last few weeks, or all of it. */
    history: "pulling" | "recent" | "complete";
    /** The last sync didn't finish: Retry. */
    failed: boolean;
    /** This account's rows so far. */
    rows: number;
  };
};

/** "Chase Checking ··0193", or just "Venmo" when there's no mask. */
export function displayName(account: Pick<AccountView, "name" | "mask">) {
  return account.mask ? `${account.name} ··${account.mask}` : account.name;
}
