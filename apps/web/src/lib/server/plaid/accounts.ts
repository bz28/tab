import "server-only";
import { type Db, schema as s, withUser } from "@tab/db";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { type AccountKind, type AccountView, displayName } from "@/components/accounts/account";
import { formatSyncTime } from "@/lib/dates";
import { VENMO_INSTITUTION } from "./api";
import { labelsLeftBehind } from "./questions";
import { rowsPerAccount } from "./status";

/** Your accounts for the Accounts screen, read as you (row-level security). Never selects the token. */
export async function accountsFor(db: Db, userId: string): Promise<AccountView[]> {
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
          status: s.plaidItems.status,
          connectedAt: s.plaidItems.connectedAt,
          lastSyncedAt: s.plaidItems.lastSyncedAt,
          disconnectedAt: s.plaidItems.disconnectedAt,
          institutionName: s.plaidItems.institutionName,
          history: s.plaidItems.historyStatus,
          syncError: s.plaidItems.syncError,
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
  const kind = (r: (typeof rows)[number]): AccountKind => (r.institutionId === VENMO_INSTITUTION ? "venmo" : r.type === "credit" ? "card" : "checking");
  return rows.map((r) => ({
    id: r.id,
    itemId: r.itemId,
    name: r.name,
    // Venmo has no account number to show.
    mask: kind(r) === "venmo" ? null : r.mask,
    kind: kind(r),
    status: r.disconnectedAt ? "disconnected" : r.status === "login_required" ? "reconnect" : "connected",
    // Formatted here, on the server, so the phone shows exactly what was rendered.
    lastSynced: formatSyncTime((r.lastSyncedAt ?? r.connectedAt).toISOString()),
    attention: [
      ...attention.filter((a) => a.accountId === r.id).map(attentionWords),
      ...leftBehind.filter((a) => a.accountId === r.id).map((a) => `${a.merchant ?? "A row"}${dayWords(a.day)}: the bank changed it and your labels couldn't move to the new version. Label it again.`),
    ],
    sync: { institution: r.institutionName ?? r.name, history: r.history, failed: r.syncError !== null, rows: perAccount.find((a) => a.accountId === r.id)?.rows ?? 0 },
    sameLogin: rows.filter((o) => o.itemId === r.itemId && o.id !== r.id).map((o) => displayName({ name: o.name, mask: kind(o) === "venmo" ? null : o.mask })),
  }));
}

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Coffee, Dec 3: Plaid sent 37.474327, which isn't whole cents. It's kept out of your totals." No ids, no account numbers. */
const dayWords = (d: string | null) => (d ? `, ${day.format(new Date(`${d}T00:00:00Z`))}` : "");

function attentionWords(a: { merchant: string | null; day: string | null; why: string | null; raw: unknown }): string {
  const when = dayWords(a.day);
  const amount = (a.raw as { amount?: unknown }).amount;
  const what = a.why === "no currency" ? "Plaid sent it with no currency" : `Plaid sent ${typeof amount === "number" ? String(amount) : "an amount"}, which isn't whole cents`;
  return `${a.merchant ?? "A row"}${when}: ${what}. It's kept out of your totals.`;
}
