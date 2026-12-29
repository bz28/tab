import "server-only";
import { schema as s } from "@tab/db";
import { eq } from "drizzle-orm";

import { type AccountKind, type AccountView, displayName } from "@/components/accounts/account";
import { formatSyncTime } from "@/lib/dates";
import { asUser } from "@/lib/server/db";
import { VENMO_INSTITUTION } from "./api";

/** Your accounts for the Accounts screen, read as you (row-level security). Never selects the token. */
export async function accountsFor(userId: string): Promise<AccountView[]> {
  const rows = await asUser(userId, (tx) =>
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
      })
      .from(s.accounts)
      .innerJoin(s.plaidItems, eq(s.plaidItems.id, s.accounts.plaidItemId))
      .orderBy(s.plaidItems.connectedAt, s.accounts.name),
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
    sameLogin: rows.filter((o) => o.itemId === r.itemId && o.id !== r.id).map((o) => displayName({ name: o.name, mask: kind(o) === "venmo" ? null : o.mask })),
  }));
}
