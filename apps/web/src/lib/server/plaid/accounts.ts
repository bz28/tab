import "server-only";
import { type Db, schema as s, withUser } from "@tab/db";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import type { AccountKind, LoginStatus, LoginView } from "@/components/accounts/account";
import { formatDay, formatTime, yearIn } from "@/lib/dates";
import { calendarNow } from "@/lib/server/clock";
import { errorWords, loginState, type StoredLogin } from "@/lib/plaid/login-state";
import { accountKind } from "./kind";
import { labelsLeftBehind } from "./questions";
import { rowsPerAccount } from "./status";

/**
 * Your bank logins for the Accounts screen, each with its accounts, in the
 * order you connected them; read as you (row-level security). Never selects
 * the token. With `itemId`, just that login (Sync now's answer).
 */
export async function loginsFor(db: Db, userId: string, now: Date = new Date(), itemId?: string): Promise<LoginView[]> {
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
  // The calendar read at the same moment as the states (in production that moment itself; screen tests pin it).
  const thisYear = yearIn(calendarNow(process.env, () => now));
  const kind = (r: (typeof rows)[number]): AccountKind => {
    const k = accountKind(r);
    return k === "credit" ? "card" : k;
  };
  const logins = new Map<string, LoginView>();
  for (const r of rows) {
    let login = logins.get(r.itemId);
    if (!login) {
      login = {
        itemId: r.itemId,
        // A login Plaid gave no bank name for goes by its first account's.
        bank: r.institutionName ?? r.name,
        name: r.institutionName ?? r.name,
        status: loginStatus(r, r.institutionName ?? r.name, now, thisYear),
        // Formatted here, on the server, so the phone shows exactly what was rendered.
        lastSynced: formatTime((r.lastSyncedAt ?? r.connectedAt).toISOString(), thisYear),
        accounts: [],
      };
      logins.set(r.itemId, login);
    }
    login.accounts.push({
      id: r.id,
      name: r.name,
      // Venmo has no account number to show.
      mask: kind(r) === "venmo" ? null : r.mask,
      kind: kind(r),
      payments: perAccount.find((a) => a.accountId === r.id)?.rows ?? 0,
      attention: [
        ...attention.filter((a) => a.accountId === r.id).map((a) => attentionWords(a, thisYear)),
        ...leftBehind.filter((a) => a.accountId === r.id).map((a) => `${a.merchant ?? "A row"}${dayWords(a.day, thisYear)}: the bank changed it and your labels couldn't move to the new version. Label it again.`),
      ],
    });
  }
  // Named among all your logins, then just the one asked for: its name is the one its card shows.
  return named([...logins.values()]).filter((l) => !itemId || l.itemId === itemId);
}

/**
 * Each login's name: its bank's, and when you have more than one login at a bank, the later ones are
 * numbered in the order you connected them ("Chase", "Chase 2"), so no two logins ever share a name.
 */
function named(logins: LoginView[]): LoginView[] {
  const seen = new Map<string, number>();
  return logins.map((l) => {
    const n = (seen.get(l.bank) ?? 0) + 1;
    seen.set(l.bank, n);
    return n === 1 ? l : { ...l, name: `${l.bank} ${n}` };
  });
}

/** The login's state (login-state.ts), its times and reason in words. */
function loginStatus(login: StoredLogin, bank: string, now: Date, thisYear: string): LoginStatus {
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
