import type { LoginStatus } from "@/components/accounts/account";
import { countOf } from "@/lib/counts";

/**
 * What asking one login to sync now came to. `status` is the login's state
 * right after, the same one its row on Accounts shows (the sync route reads it
 * with loginsFor), or null when Tab didn't answer at all.
 */
export type SyncResult = {
  /** The login's name, as its card is headed ("Chase", or "Chase 2" for a second Chase login). */
  name: string;
  /** Payments that came in with it. */
  added: number;
  /** Asked less than a minute ago: it wasn't checked, try again in this many seconds. */
  wait?: number;
  /** The login's state after the sync; null: no answer (offline), undefined: it's no longer connected. */
  status: LoginStatus | null | undefined;
};

/** "3 new payments", "1 new payment". */
const newPayments = (n: number) => countOf(n, "new payment");

/** "Chase", "Chase and Amex", "Chase, Amex and BofA". */
const together = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));

/**
 * What Sync now's notice says, from each login's state after it, so the
 * notice never contradicts the rows: "Up to date" only for logins whose row
 * says so, and a login still pulling its history says that instead.
 */
export function syncNotice(results: SyncResult[]): string {
  const upToDate = results.filter((r) => !r.wait && r.status?.kind === "ok").map((r) => r.name);
  const added = results.reduce((n, r) => n + r.added, 0);
  const others = results.flatMap((r) => loginWords(r) ?? []);
  const allUpToDate = others.length === 0 && upToDate.length > 0;
  return [
    added > 0 ? `${newPayments(added)}.` : allUpToDate ? "Up to date: nothing new yet." : null,
    !allUpToDate && upToDate.length > 0 ? `${together(upToDate)} ${upToDate.length > 1 ? "are" : "is"} up to date.` : null,
    ...others,
  ]
    .filter(Boolean)
    .join(" ");
}

/** One login's words, unless it's up to date (those go together). */
function loginWords({ name, wait, status }: SyncResult): string | null {
  if (wait) return `${name} was just checked: try again in ${wait} ${wait === 1 ? "second" : "seconds"}.`;
  if (status === null) return `${name} didn't sync. Tab tries again on its own.`;
  if (status === undefined) return `${name} is no longer connected.`;
  switch (status.kind) {
    case "ok":
      return null;
    case "pulling":
      return `Still pulling ${name}'s history.`;
    case "syncing":
      return `Still checking ${name}.`;
    case "signInAgain":
      return `${name} needs you to sign in again.`;
    case "failed":
      return status.retrying ? `${name} didn't sync. Tab tries again on its own.` : `${name} can't sync any more: see below.`;
    case "disconnected":
      return `${name} is no longer connected.`;
  }
}
