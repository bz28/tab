import { createDb, encryptToken, schema as s, withUser } from "@tab/db";
import type { Page } from "@playwright/test";
import { and, eq, isNull } from "drizzle-orm";
import { VENMO_INSTITUTION } from "../src/lib/server/plaid/kind";

/** The fake token key the e2e app runs with (playwright.config.ts passes it on). */
export const E2E_TOKEN_KEY = Buffer.alloc(32, 1).toString("base64");

/**
 * Gives the signed-in fake user the made-up December's three accounts, fresh:
 * Chase (Checking ··0193 and Sapphire ··4821, one login, connected Dec 8 so Tab starts Dec 1, synced Dec 28) and
 * Venmo (its login expired: Plaid said so Dec 27, after its last sync on Dec 26). Whatever they had is replaced.
 * The tokens are made up; the e2e fake Plaid accepts anything.
 */
export async function seedAccounts(page: Page) {
  const me = (await (await page.request.get("/api/me")).json()) as { email: string };
  const { db, close } = createDb(process.env.DATABASE_URL ?? "");
  try {
    const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, me.email));
    if (!user) throw new Error("seedAccounts: no such user");
    // The only rows e2e adds are bare ones (addRowNeedingAttention); they go with their accounts.
    await db.delete(s.transactions).where(eq(s.transactions.userId, user.id));
    await db.delete(s.plaidItems).where(eq(s.plaidItems.userId, user.id));
    await withUser(db, user.id, async (tx) => {
      const token = encryptToken("access-sandbox-e2e-fake", E2E_TOKEN_KEY);
      const [chase, venmo] = await tx
        .insert(s.plaidItems)
        .values([
          { userId: user.id, plaidItemId: `e2e-chase-${user.id}`, institutionId: "ins_56", institutionName: "Chase", accessTokenEncrypted: token, connectedAt: new Date("2026-12-08T09:00:00-05:00"), lastSyncedAt: new Date("2026-12-28T22:52:00-05:00"), historyStatus: "complete" },
          { userId: user.id, plaidItemId: `e2e-venmo-${user.id}`, institutionId: VENMO_INSTITUTION, institutionName: "Venmo", accessTokenEncrypted: token, syncError: "ITEM_LOGIN_REQUIRED", syncErrorAt: new Date("2026-12-27T08:30:00-05:00"), connectedAt: new Date("2026-12-08T09:05:00-05:00"), lastSyncedAt: new Date("2026-12-26T09:14:00-05:00"), historyStatus: "complete" },
        ])
        .returning({ id: s.plaidItems.id });
      await tx.insert(s.accounts).values([
        { userId: user.id, plaidItemId: chase!.id, plaidAccountId: `e2e-checking-${user.id}`, name: "Chase Checking", mask: "0193", type: "depository", subtype: "checking", currency: "USD" },
        { userId: user.id, plaidItemId: chase!.id, plaidAccountId: `e2e-sapphire-${user.id}`, name: "Chase Sapphire", mask: "4821", type: "credit", subtype: "credit card", currency: "USD" },
        { userId: user.id, plaidItemId: venmo!.id, plaidAccountId: `e2e-venmo-${user.id}`, name: "Venmo", mask: "4442", type: "depository", subtype: "checking", currency: "USD" },
      ]);
    });
  } finally {
    await close();
  }
}

/** A Sapphire row Plaid sent with an amount that isn't whole cents (Plaid's dynamic sandbox does), stored as the sync would. */
export async function addRowNeedingAttention(page: Page) {
  const me = (await (await page.request.get("/api/me")).json()) as { email: string };
  const { db, close } = createDb(process.env.DATABASE_URL ?? "");
  try {
    const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, me.email));
    if (!user) throw new Error("addRowNeedingAttention: no such user");
    await withUser(db, user.id, async (tx) => {
      const [sapphire] = await tx.select({ id: s.accounts.id }).from(s.accounts).where(eq(s.accounts.name, "Chase Sapphire"));
      await tx.insert(s.transactions).values({
        userId: user.id,
        accountId: sapphire!.id,
        provider: "plaid",
        providerTransactionId: `e2e-odd-${crypto.randomUUID()}`,
        amountCents: null,
        needsAttention: "amount isn't whole cents",
        currency: "USD",
        postedDate: "2026-12-03",
        pending: false,
        merchant: "Cleo AI",
        raw: { amount: 37.474327, name: "Cleo AI" },
      });
    });
  } finally {
    await close();
  }
}

/** Bare rows on the signed-in user's accounts (by account name), stored as the sync would. Made-up rows only. */
export async function addRows(page: Page, rows: { account: string; amount: number; name: string; date: string }[]): Promise<string[]> {
  const me = (await (await page.request.get("/api/me")).json()) as { email: string };
  const { db, close } = createDb(process.env.DATABASE_URL ?? "");
  try {
    const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, me.email));
    if (!user) throw new Error("addRows: no such user");
    return await withUser(db, user.id, async (tx) => {
      const accounts = await tx.select({ id: s.accounts.id, name: s.accounts.name }).from(s.accounts);
      const ids: string[] = [];
      for (const r of rows) {
        const account = accounts.find((a) => a.name === r.account);
        if (!account) throw new Error(`addRows: no account ${r.account}`);
        const [row] = await tx
          .insert(s.transactions)
          .values({
            userId: user.id,
            accountId: account.id,
            provider: "plaid",
            providerTransactionId: `e2e-${crypto.randomUUID()}`,
            amountCents: r.amount,
            currency: "USD",
            postedDate: r.date,
            pending: false,
            merchant: r.name,
            raw: { name: r.name },
          })
          .returning({ id: s.transactions.id });
        if (row) ids.push(row.id);
      }
      return ids;
    });
  } finally {
    await close();
  }
}

/** The token of a login the e2e fake Plaid answers with a 500, as if Plaid were down (fake-plaid-server.ts). */
const DOWN_TOKEN = "access-sandbox-e2e-down";

/**
 * Changes one of the signed-in user's seeded logins (by bank name) for a
 * test of its state: Plaid down for it, a token saved under another key (one
 * Tab can't read), the Sync now minute forgotten so Retry goes through, or
 * Plaid's first pull of its history still coming in.
 */
export async function setLogin(page: Page, institution: "Chase" | "Venmo", change: { plaid?: "down" | "up" | "unreadable"; askedAgo?: "long"; history?: "pulling" }) {
  const me = (await (await page.request.get("/api/me")).json()) as { email: string };
  const { db, close } = createDb(process.env.DATABASE_URL ?? "");
  try {
    const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, me.email));
    if (!user) throw new Error("setLogin: no such user");
    const token =
      change.plaid === "down"
        ? encryptToken(DOWN_TOKEN, E2E_TOKEN_KEY)
        : change.plaid === "unreadable"
          ? encryptToken("access-sandbox-e2e-fake", Buffer.alloc(32, 2).toString("base64"))
          : change.plaid === "up"
            ? encryptToken("access-sandbox-e2e-fake", E2E_TOKEN_KEY)
            : undefined;
    await withUser(db, user.id, (tx) =>
      tx
        .update(s.plaidItems)
        .set({ ...(token ? { accessTokenEncrypted: token } : {}), ...(change.askedAgo ? { syncRequestedAt: null } : {}), ...(change.history ? { historyStatus: change.history } : {}) })
        .where(and(eq(s.plaidItems.institutionName, institution), isNull(s.plaidItems.disconnectedAt))),
    );
  } finally {
    await close();
  }
}
