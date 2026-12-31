import { encryptToken, schema as s, withUser, type Db } from "@tab/db";
import { createTestDatabase } from "@tab/db/testing";
import { effectiveLabels, ME, openSharesOf, NEW_YORK, openOn, type PersonId } from "@tab/ledger";

import type { Change } from "@/lib/labels/changes";
import { loadState } from "@/lib/server/labels/load";
import { commitUnits, lockUser } from "@/lib/server/labels/write-path";
import { syncItem, type SyncDeps } from "@/lib/server/plaid/sync";
import { VENMO_INSTITUTION } from "@/lib/server/plaid/kind";
import { PlaidApiError, type PlaidApi } from "@/lib/server/plaid/api";

import { bigBanks } from "./big-history";
import type { FakeBank } from "./fake-plaid";

const KEY = Buffer.alloc(32, 7).toString("base64"); // a fake test key

/** Plaid for several logins: each call goes to the fake bank whose access token it carries. */
function banksByToken(...banks: FakeBank[]): PlaidApi {
  const bank = (token: string) => {
    const found = banks.find((b) => b.accessToken === token);
    if (!found) throw new PlaidApiError("INVALID_ACCESS_TOKEN");
    return found;
  };
  return {
    createLinkToken: async () => "link-sandbox-fake",
    exchangePublicToken: async () => {
      throw new PlaidApiError("INVALID_PUBLIC_TOKEN");
    },
    institution: async (token) => bank(token).institution(),
    accounts: async (token) => bank(token).accounts(token),
    syncTransactions: (token, cursor) => bank(token).syncTransactions(token, cursor),
    removeItem: (token) => bank(token).removeItem(token),
    webhookKey: async () => {
      throw new PlaidApiError("INVALID_WEBHOOK_VERIFICATION_KEY_ID");
    },
  };
}

/**
 * A made-up user at a real user's size, labeled the way a year of use labels it: two years of
 * made-up history (`big-history.ts`, about 3,150 rows) synced through the real sync and pairing,
 * Alex, Sam and Jordan, every sixth purchase split with one of them, their Venmo payments linked to
 * what they owe. Every change goes through the write path, with history. What the screen-size tests and the measurements read.
 */
export async function labeledUser(db: Db, days = 730, start = "2025-01-01") {
  const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
  return { userId: user!.id, ...(await labeledHistory(db, user!.id, days, start)) };
}

/** The same history and labels, loaded into an account that has nothing yet (the measurements' signed-up one). */
export async function labeledHistory(db: Db, userId: string, days = 730, start = "2025-01-01") {
  const { bank, venmo, history } = bigBanks(days, start);
  const login = async (b: FakeBank, institutionId: string, name: string) =>
    (await withUser(db, userId, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: b.plaidItemId, institutionId, institutionName: name, accessTokenEncrypted: encryptToken(b.accessToken, KEY), connectedAt: new Date("2026-12-08T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    ))[0]!.id;
  const deps: SyncDeps = { db, plaid: banksByToken(bank, venmo), tokenKey: KEY };
  await syncItem(deps, await login(bank, "ins_56", "Chase"));
  await syncItem(deps, await login(venmo, VENMO_INSTITUTION, "Venmo"));

  /** Units through the write path in one batch, as you. */
  const commit = (units: Change[][]) =>
    withUser(db, userId, async (tx) => {
      await lockUser(tx, userId);
      const run = await commitUnits(tx, userId, "user", await loadState(tx, userId), units);
      if (run.refused.length > 0) throw new Error(`refused: ${run.refused.map((r) => r.error).join("; ")}`);
      return run;
    });
  await commit([["Alex Chen"], ["Sam Park"], ["Jordan Lee"]].map(([name]) => [{ kind: "createPerson", name: name! }]));
  let state = await withUser(db, userId, (tx) => loadState(tx, userId));
  const friends: PersonId[] = state.ledger.people.filter((p) => p.id !== ME).map((p) => p.id);
  const friendOf = new Map(state.ledger.people.map((p) => [p.name, p.id]));

  // Every sixth purchase split evenly with one friend, in turn.
  const purchases = state.ledger.rows.filter((r) => r.amount < 0 && !r.pending && effectiveLabels(state.ledger, r).type === "Spending");
  await commit(purchases.filter((_, i) => i % 6 === 0).map((r, i) => [{ kind: "splitEven", rowId: r.id, people: [ME, friends[i % friends.length]!] }]));

  // Each friend's Venmo payments linked to what they owe, oldest share first, as far as each payment goes.
  state = await withUser(db, userId, (tx) => loadState(tx, userId));
  const links: Change[][] = [];
  const taken = new Map<string, number>();
  for (const row of state.ledger.rows) {
    const person = friendOf.get(row.name);
    if (!person || row.amount <= 0 || state.pairs[row.id]) continue;
    let budget = row.amount;
    const picks: { share: { rowId: string; person: string }; amount: number }[] = [];
    for (const share of openSharesOf(state.ledger, person, NEW_YORK)) {
      if (!("rowId" in share) || budget <= 0) continue;
      const key = `${share.rowId}:${share.person}`;
      const open = openOn(state.ledger, share) - (taken.get(key) ?? 0);
      if (open <= 0) continue;
      const amount = Math.min(open, budget);
      picks.push({ share, amount });
      taken.set(key, (taken.get(key) ?? 0) + amount);
      budget -= amount;
    }
    if (picks.length > 0) links.push([{ kind: "link", paymentRowId: row.id, picks }]);
  }
  await commit(links);

  return { rows: history.bank.length + history.venmo.length, splits: Math.ceil(purchases.length / 6), links: links.length };
}

/** A fresh test database holding one `labeledUser`. */
export async function databaseWithLabeledUser(serverUrl: string, days = 730, start = "2025-01-01") {
  const t = await createTestDatabase(serverUrl);
  const user = await labeledUser(t.db, days, start);
  return { ...t, ...user };
}

/**
 * How many bytes a value takes on the wire as React sends it (a page's props, a server action's reply): its JSON,
 * with an object or array that's already been sent once sent again as a short reference, as React's Flight does.
 */
export function wireBytes(value: unknown): number {
  const seen = new Set<object>();
  const walk = (v: unknown): string => {
    if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
    if (seen.has(v)) return '"$1f"';
    seen.add(v);
    if (Array.isArray(v)) return `[${v.map(walk).join(",")}]`;
    const entries = Object.entries(v).filter(([, x]) => x !== undefined);
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${walk(x)}`).join(",")}}`;
  };
  return Buffer.byteLength(walk(value));
}
