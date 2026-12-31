import "server-only";
import { type Db, schema as s, withUser } from "@tab/db";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { type AccountKind, type AccountState, type AccountView, displayName } from "@/components/accounts/account";
import { formatDay, formatTime, yearIn } from "@/lib/dates";
import { errorWords, loginState, type StoredLogin } from "@/lib/plaid/login-state";
import { accountKind } from "./kind";
import { labelsLeftBehind } from "./questions";
import { rowsPerAccount } from "./status";

/** Your accounts for the Accounts screen, read as you (row-level security). Never selects the token. */
export async function accountsFor(db: Db, userId: string, now: Date = new Date()): Promise<AccountView[]> {
  const [rows, leftBehind, attention, perAccount] = await withUser(db, userId, (tx) =>
    Promise.all([
      tx
        .select({
          id: s.accounts.id,
          name: s.accounts.name,
          mask: s.accounts.mask,
          type: s.accounts.type,
          itemId: s.plaidItems.id,
          institutionId: s.plaidItems.institutionId,
          connectedAt: s.plaidItems.connectedAt,
          lastSyncedAt: s.plaidItems.lastSyncedAt,
          disconnectedAt: s.plaidItems.disconnectedAt,
          institutionName: s.plaidItems.institutionName,
          historyStatus: s.plaidItems.historyStatus,
          syncError: s.plaidItems.syncError,
          syncErrorAt: s.plaidItems.syncErrorAt,
          syncingSince: s.plaidItems.syncingSince,
        })
        .from(s.accounts)
        .innerJoin(s.plaidItems, eq(s.plaidItems.id, s.accounts.plaidItemId))
        .orderBy(s.plaidItems.connectedAt, s.accounts.name),
      // Rows Tab couldn't read: kept out of every total, named here so you know.
      labelsLeftBehind(tx),
      tx
        .select({ accountId: s.transactions.accountId, merchant: s.transactions.merchant, day: s.transactions.postedDate, why: s.transactions.needsAttention, raw: s.transactions.raw })
        .from(s.transactions)
        .where(and(isNotNull(s.transactions.needsAttention), isNull(s.transactions.supersededById), eq(s.transactions.removed, false)))
        .orderBy(s.transactions.postedDate),
      rowsPerAccount(tx, userId),
    ]),
  );
  // Days and times in this year are written without it.
  const thisYear = yearIn(now);
  const kind = (r: (typeof rows)[number]): AccountKind => {
    const k = accountKind(r);
    return k === "credit" ? "card" : k;
  };
  return rows.map((r) => ({
    id: r.id,
    itemId: r.itemId,
    name: r.name,
    // Venmo has no account number to show.
    mask: kind(r) === "venmo" ? null : r.mask,
    kind: kind(r),
    state: accountState(r, r.institutionName ?? r.name, now, thisYear),
    // Formatted here, on the server, so the phone shows exactly what was rendered.
    lastSynced: formatTime((r.lastSyncedAt ?? r.connectedAt).toISOString(), thisYear),
    institution: r.institutionName ?? r.name,
    payments: perAccount.find((a) => a.accountId === r.id)?.rows ?? 0,
    attention: [
      ...attention.filter((a) => a.accountId === r.id).map((a) => attentionWords(a, thisYear)),
      ...leftBehind.filter((a) => a.accountId === r.id).map((a) => `${a.merchant ?? "A row"}${dayWords(a.day, thisYear)}: the bank changed it and your labels couldn't move to the new version. Label it again.`),
    ],
    sameLogin: rows.filter((o) => o.itemId === r.itemId && o.id !== r.id).map((o) => displayName({ name: o.name, mask: kind(o) === "venmo" ? null : o.mask })),
  }));
}

/** The login's state (login-state.ts), its times and reason in words. */
function accountState(login: StoredLogin, bank: string, now: Date, thisYear: string): AccountState {
  const state = loginState(login, now);
  switch (state.kind) {
    case "signInAgain":
      return { kind: "signInAgain", why: errorWords(state.code, bank) };
    case "failed":
      return { kind: "failed", retrying: state.retrying, why: errorWords(state.code, bank), tried: formatTime(state.at.toISOString(), thisYear) };
    default:
      return state;
  }
}

/** "Coffee, Dec 3: Plaid sent 37.474327, which isn't whole cents. It's kept out of your totals." No ids, no account numbers. */
const dayWords = (d: string | null, thisYear: string) => (d ? `, ${formatDay(d, thisYear)}` : "");

function attentionWords(a: { merchant: string | null; day: string | null; why: string | null; raw: unknown }, thisYear: string): string {
  const when = dayWords(a.day, thisYear);
  const amount = (a.raw as { amount?: unknown }).amount;
  const what = a.why === "no currency" ? "Plaid sent it with no currency" : `Plaid sent ${typeof amount === "number" ? String(amount) : "an amount"}, which isn't whole cents`;
  return `${a.merchant ?? "A row"}${when}: ${what}. It's kept out of your totals.`;
}
