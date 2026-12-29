import type { AccountKind } from "@/lib/sample-data";

/** An account as the Accounts screen shows it. */
export type AccountView = {
  id: string;
  name: string;
  mask: string | null;
  kind: AccountKind;
  /** "disconnected": no longer syncing, its history kept. */
  status: "connected" | "reconnect" | "disconnected";
  /** Already formatted, e.g. "Dec 28, 10:52 PM". */
  lastSynced: string;
};

/** "Chase Checking ··0193", or just "Venmo" when there's no mask. */
export function displayName(account: Pick<AccountView, "name" | "mask">) {
  return account.mask ? `${account.name} ··${account.mask}` : account.name;
}
