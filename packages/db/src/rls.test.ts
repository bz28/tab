import { readFileSync } from "node:fs";
import { eq, getTableColumns, getTableName, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Db, withUser } from "./client";
import { encryptToken } from "./crypto";
import * as s from "./schema";
import { createTestDatabase, testDatabaseUrl } from "./testing";

const serverUrl = testDatabaseUrl(process.env.DATABASE_URL);
const KEY = Buffer.alloc(32, 7).toString("base64"); // a fake test key

/** Every user-owned table, each of which the test fills for user A. */
const dataTables: PgTable[] = [
  s.plaidItems,
  s.accounts,
  s.transactions,
  s.categories,
  s.bankCategoryMappings,
  s.labels,
  s.people,
  s.personNames,
  s.payeeRules,
  s.startingBalances,
  s.shares,
  s.cashPayments,
  s.links,
  s.onMeMarks,
  s.transferPairs,
  s.labelEvents,
  s.reviewDrafts,
];
const authOnlyTables = ["sessions", "auth_accounts", "verifications", "passkeys", "plaid_revokes_owed"];

const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    // drizzle wraps the driver's error; the Postgres message is on `cause`.
    const err = e as Error & { cause?: Error };
    return `${err.message} ${err.cause?.message ?? ""}`;
  }
  throw new Error("expected the query to fail");
};

/** The one row a query returned (fails the test if there wasn't one). */
function one<T>(rows: T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("expected a row");
  return row;
}

async function makeUser(db: Db, name: string) {
  return one(await db.insert(s.users).values({ name, email: `${name.toLowerCase()}@example.com` }).returning()).id;
}

/** One of everything for `userId`, written through the app path (withUser). */
async function fillEverything(db: Db, userId: string) {
  return withUser(db, userId, async (tx) => {
    const itemId = crypto.randomUUID();
    await tx.insert(s.plaidItems).values({
      id: itemId,
      userId,
      plaidItemId: `item-${itemId}`,
      institutionName: "Fake Bank",
      accessTokenEncrypted: encryptToken("access-sandbox-fake", KEY),
    });
    const account = one(
      await tx
        .insert(s.accounts)
      .values({ userId, plaidItemId: itemId, plaidAccountId: `acct-${itemId}`, name: "Chase Checking", mask: "0193", type: "depository", currency: "USD" })
        .returning(),
    );
    const row = (n: string, amountCents: number) => ({
      userId,
      accountId: account.id,
      provider: "plaid",
      providerTransactionId: `${n}-${itemId}`,
      amountCents,
      currency: "USD",
      authorizedDate: "2026-12-05",
      postedDate: "2026-12-06",
      pending: false,
      merchant: n,
      raw: { name: n },
    });
    const [tickets, venmoIn, cardPayment] = await tx
      .insert(s.transactions)
      .values([row("Ticketmaster", -20000), row("Venmo Alex", 15000), row("Card payment", -5000)])
      .returning();
    if (!tickets || !venmoIn || !cardPayment) throw new Error("fixture rows missing");
    const category = one(await tx.insert(s.categories).values({ userId, name: "Concerts" }).returning());
    await tx.insert(s.bankCategoryMappings).values({ userId, bankCategory: "ENTERTAINMENT", categoryId: category.id });
    await tx.insert(s.labels).values({ userId, transactionId: tickets.id, type: "spending", splitMode: "even", categoryId: category.id });
    const alex = one(await tx.insert(s.people).values({ userId, name: "Alex", venmoHandle: "alex-example" }).returning());
    await tx.insert(s.startingBalances).values({ userId, personId: alex.id, amountCents: 2500, currency: "USD", asOf: "2026-12-01" });
    await tx.insert(s.personNames).values({ userId, personId: alex.id, name: "Alex C", nameKey: "alex c" });
    await tx.insert(s.payeeRules).values({ userId, payeeName: "Ticketmaster", payeeKey: "ticketmaster", accountId: account.id, setsCategory: true, categoryId: category.id });
    const [, alexShare] = await tx
      .insert(s.shares)
      .values([
        { userId, transactionId: tickets.id, personId: null, amountCents: -10000 },
        { userId, transactionId: tickets.id, personId: alex.id, amountCents: -10000 },
      ])
      .returning();
    if (!alexShare) throw new Error("fixture share missing");
    await tx.insert(s.links).values({ userId, incomingTransactionId: venmoIn.id, shareId: alexShare.id, amountCents: 10000 });
    const cash = one(await tx.insert(s.cashPayments).values({ userId, personId: alex.id, paidOn: "2026-12-20", how: "Cash" }).returning());
    await tx.insert(s.links).values({ userId, cashPaymentId: cash.id, startingBalanceId: null, shareId: alexShare.id, amountCents: 500 });
    await tx.insert(s.onMeMarks).values({ userId, shareId: alexShare.id, amountCents: 1000 });
    await tx.insert(s.transferPairs).values({ userId, countedTransactionId: venmoIn.id, hiddenTransactionId: cardPayment.id, pairedBy: "rule" });
    await tx.insert(s.labelEvents).values({ userId, actor: "user", entity: "labels", entityId: tickets.id, transactionId: tickets.id, before: null, after: { type: "spending" } });
    await tx.insert(s.reviewDrafts).values({ userId, transactionId: tickets.id, rowVersion: "fake", draftedAmountCents: -20000, draft: { answer: null, categoryId: null } });
    return { itemId, accountId: account.id, ticketsId: tickets.id, alexId: alex.id, alexShareId: alexShare.id, categoryId: category.id };
  });
}

/** Reads a table's rows by their owner, without selecting columns tab_app can't read (plaid_items' token). Every data table has user_id. */
const idsOf = (table: PgTable) => sql`select user_id from ${table}`;

describe.skipIf(!serverUrl)("row-level security", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let userA: string;
  let userB: string;
  let a: Awaited<ReturnType<typeof fillEverything>>;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
    userA = await makeUser(db, "Avery");
    userB = await makeUser(db, "Blake");
    a = await fillEverything(db, userA);
  });
  afterAll(() => drop?.());

  test("I1 a second fake user reads nothing of the first user's, through the app layer", async () => {
    for (const table of dataTables) {
      const asA = await withUser(db, userA, (tx) => tx.execute(idsOf(table)));
      const asB = await withUser(db, userB, (tx) => tx.execute(idsOf(table)));
      expect(asA.length, getTableName(table)).toBeGreaterThan(0);
      expect(asB, getTableName(table)).toEqual([]);
    }
    const people = await withUser(db, userB, (tx) => tx.select().from(s.people));
    expect(people).toEqual([]);
    const visibleUsers = await withUser(db, userB, (tx) => tx.select({ id: s.users.id }).from(s.users));
    expect(visibleUsers).toEqual([{ id: userB }]);
  });

  test("I1 a second fake user reads nothing of the first user's, directly in the database", async () => {
    // Plain SQL, no Drizzle helpers: the database itself enforces this.
    const counts = await db.transaction(async (tx) => {
      await tx.execute(sql`set local role tab_app`);
      await tx.execute(sql.raw(`set local app.user_id = '${userB}'`));
      const out: Record<string, unknown> = {};
      for (const table of dataTables) {
        const name = getTableName(table);
        out[name] = one(await tx.execute(sql.raw(`select count(*)::int as n from ${name}`))).n;
      }
      return out;
    });
    expect(Object.values(counts).every((n) => n === 0), JSON.stringify(counts)).toBe(true);
  });

  test("I1 with no user set, the app role sees no rows at all", async () => {
    const rows = await db.transaction(async (tx) => {
      await tx.execute(sql`set local role tab_app`);
      return Promise.all([...dataTables.map((t) => tx.execute(idsOf(t))), tx.execute(sql`select id from users`)]);
    });
    expect(rows.flat()).toEqual([]);
  });

  test("I1 a second fake user can't write, change or delete the first user's rows", async () => {
    expect(await errorOf(withUser(db, userB, (tx) => tx.insert(s.people).values({ userId: userA, name: "Sam" })))).toMatch(/row-level security/);
    const changed = await withUser(db, userB, (tx) => tx.update(s.people).set({ name: "Jordan" }).where(eq(s.people.id, a.alexId)).returning());
    expect(changed).toEqual([]);
    const deleted = await withUser(db, userB, (tx) => tx.delete(s.categories).where(eq(s.categories.id, a.categoryId)).returning());
    expect(deleted).toEqual([]);
    const [alex] = await withUser(db, userA, (tx) => tx.select().from(s.people).where(eq(s.people.id, a.alexId)));
    expect(alex?.name).toBe("Alex");
  });

  test("I1 a second fake user can't point their rows at the first user's rows", async () => {
    // Foreign-key checks skip RLS, so (user_id, id) foreign keys do this job.
    const msg = await errorOf(
      withUser(db, userB, (tx) => tx.insert(s.shares).values({ userId: userB, transactionId: a.ticketsId, personId: null, amountCents: -100 })),
    );
    expect(msg).toMatch(/foreign key/);
    const msg2 = await errorOf(withUser(db, userB, (tx) => tx.insert(s.links).values({ userId: userB, incomingTransactionId: null, shareId: a.alexShareId, amountCents: 100 })));
    expect(msg2).toMatch(/foreign key/);
  });

  test("I1 a second fake user's rows never collide with the first user's, so a conflict can't reveal them", async () => {
    // Unique checks skip RLS too; every unique key (besides the random primary key) starts with user_id.
    await withUser(db, userB, (tx) =>
      tx.insert(s.plaidItems).values({ userId: userB, plaidItemId: `item-${a.itemId}`, accessTokenEncrypted: encryptToken("access-sandbox-fake-2", KEY) }),
    );
    const [[mine], [theirs]] = await Promise.all([
      withUser(db, userA, (tx) => tx.execute(sql`select count(*)::int as n from plaid_items`)),
      withUser(db, userB, (tx) => tx.execute(sql`select count(*)::int as n from plaid_items`)),
    ]);
    expect([mine?.n, theirs?.n]).toEqual([1, 1]);
  });

  test("the app role can't read a Plaid access token, even its own", async () => {
    const msg = await errorOf(withUser(db, userA, (tx) => tx.execute(sql`select access_token_encrypted from plaid_items`)));
    expect(msg).toMatch(/permission denied/);
    // What Accounts reads of a login's state, it can read.
    const [item] = await withUser(db, userA, (tx) =>
      tx.select({ id: s.plaidItems.id, syncError: s.plaidItems.syncError, syncErrorAt: s.plaidItems.syncErrorAt, syncingSince: s.plaidItems.syncingSince }).from(s.plaidItems),
    );
    expect(item).toEqual({ id: a.itemId, syncError: null, syncErrorAt: null, syncingSince: null });
  });

  test("the app role can't touch sign-in tables or other users' sign-in data", async () => {
    for (const table of authOnlyTables) {
      expect(await errorOf(withUser(db, userA, (tx) => tx.execute(sql.raw(`select 1 from ${table}`))))).toMatch(/permission denied/);
    }
    expect(await errorOf(withUser(db, userA, (tx) => tx.update(s.users).set({ name: "x" }).where(eq(s.users.id, userA))))).toMatch(/permission denied/);
  });

  test("rows are stored as they came in: no edits, no deletes, only marking removed", async () => {
    const edit = withUser(db, userA, (tx) => tx.update(s.transactions).set({ amountCents: -1 }).where(eq(s.transactions.id, a.ticketsId)));
    expect(await errorOf(edit)).toMatch(/stored as they came in/);
    // The owner (the sync job) can't edit a row either.
    expect(await errorOf(db.update(s.transactions).set({ merchant: "x" }).where(eq(s.transactions.id, a.ticketsId)))).toMatch(/stored as they came in/);
    const del = withUser(db, userA, (tx) => tx.delete(s.transactions).where(eq(s.transactions.id, a.ticketsId)));
    expect(await errorOf(del)).toMatch(/permission denied/);
    const [removed] = await withUser(db, userA, (tx) =>
      tx.update(s.transactions).set({ removed: true }).where(eq(s.transactions.id, a.ticketsId)).returning({ removed: s.transactions.removed }),
    );
    expect(removed).toEqual({ removed: true });
  });

  test("a modified row is a new version: the old one can only be marked superseded by exactly that version", async () => {
    const [old] = await db.select().from(s.transactions).where(eq(s.transactions.id, a.ticketsId));
    if (!old) throw new Error("fixture row missing");
    const { id: _id, createdAt: _c, supersededById: _s, removed: _r, ...data } = old;
    const v2 = one(await withUser(db, userA, (tx) => tx.insert(s.transactions).values({ ...data, version: 2, amountCents: -21000 }).returning()));
    const v3 = one(await withUser(db, userA, (tx) => tx.insert(s.transactions).values({ ...data, version: 3, amountCents: -22000 }).returning()));
    const supersede = (rowId: string, by: string | null) =>
      withUser(db, userA, (tx) => tx.update(s.transactions).set({ supersededById: by }).where(eq(s.transactions.id, rowId)).returning());

    // Skipping a version, or pointing at another row or itself, is refused.
    expect(await errorOf(supersede(old.id, v3.id))).toMatch(/next version/);
    const [venmo] = await withUser(db, userA, (tx) => tx.select({ id: s.transactions.id }).from(s.transactions).where(eq(s.transactions.merchant, "Venmo Alex")));
    expect(await errorOf(supersede(old.id, venmo?.id ?? ""))).toMatch(/next version/);
    expect(await errorOf(supersede(old.id, old.id))).toMatch(/next version/);
    // The next version is accepted, once; it can't be undone or moved.
    expect(one(await supersede(old.id, v2.id)).supersededById).toBe(v2.id);
    expect(await errorOf(supersede(old.id, null))).toMatch(/stays superseded/);
    expect(await errorOf(supersede(old.id, v3.id))).toMatch(/stays superseded/);
    expect(one(await supersede(v2.id, v3.id)).supersededById).toBe(v3.id);
    // A row arrives current: it can't be stored already superseded, by the app or the owner.
    const born = { ...data, version: 4, supersededById: venmo?.id ?? null };
    expect(await errorOf(withUser(db, userA, (tx) => tx.insert(s.transactions).values(born)))).toMatch(/a new row is current/);
    expect(await errorOf(db.insert(s.transactions).values(born))).toMatch(/a new row is current/);
    // The same provider id and version can't be stored twice.
    expect(await errorOf(withUser(db, userA, (tx) => tx.insert(s.transactions).values({ ...data, version: 2 })))).toMatch(/duplicate key/);
  });

  test("D15 when the bank dropped a row is set once, with removed, on a bank row only, and never moves", async () => {
    const [old] = await db.select().from(s.transactions).where(eq(s.transactions.id, a.ticketsId));
    if (!old) throw new Error("fixture row missing");
    const { id: _id, createdAt: _c, supersededById: _s, removed: _r, removedAt: _ra, ...data } = old;
    const live = one(await db.insert(s.transactions).values({ ...data, providerTransactionId: "dropped-later" }).returning());
    const set = (values: Partial<typeof s.transactions.$inferInsert>) => errorOf(db.update(s.transactions).set(values).where(eq(s.transactions.id, live.id)));
    // Not on a row that's still here, and not on its own.
    expect(await set({ removedAt: "2026-12-20T12:00:00.000Z" })).toMatch(/set once/);
    const [dropped] = await withUser(db, userA, (tx) =>
      tx.update(s.transactions).set({ removed: true, removedAt: "2026-12-20T12:00:00.000Z" }).where(eq(s.transactions.id, live.id)).returning({ removedAt: s.transactions.removedAt }),
    );
    expect(new Date(dropped?.removedAt ?? "").toISOString()).toBe("2026-12-20T12:00:00.000Z");
    // Once set, it never moves or clears, by the app or the owner.
    expect(await set({ removedAt: "2026-12-21T12:00:00.000Z" })).toMatch(/set once/);
    expect(await set({ removedAt: null })).toMatch(/set once/);
    // A row can't arrive with one unless it arrives dropped.
    expect(await errorOf(db.insert(s.transactions).values({ ...data, providerTransactionId: "born-dropped", removedAt: "2026-12-20T12:00:00.000Z" }))).toMatch(/only on a removed bank row/);
  });

  test("D15 migration 0017 dates bank rows dropped before it at the migration, and nothing else", async () => {
    const backfill = readFileSync(new URL("../drizzle/0017_removed_at.sql", import.meta.url), "utf8")
      .split("--> statement-breakpoint")
      .map((part) => part.trim())
      .find((part) => /^(--.*\n)*UPDATE "transactions"/.test(part));
    expect(backfill).toBeDefined();
    const [old] = await db.select().from(s.transactions).where(eq(s.transactions.id, a.ticketsId));
    if (!old) throw new Error("fixture row missing");
    const { id: _id, createdAt: _c, supersededById: _s, removed: _r, removedAt: _ra, ...data } = old;
    // Dropped before the column: removed, with no time.
    const before = one(await db.insert(s.transactions).values({ ...data, providerTransactionId: "dropped-before-0017", removed: true }).returning());
    const dated = one(await db.insert(s.transactions).values({ ...data, providerTransactionId: "dropped-dated", removed: true, removedAt: "2026-12-20T12:00:00.000Z" }).returning());
    const live = one(await db.insert(s.transactions).values({ ...data, providerTransactionId: "still-here" }).returning());
    const started = Date.now();
    await db.execute(sql.raw(backfill ?? ""));
    const read = async (id: string) => one(await db.select({ removedAt: s.transactions.removedAt }).from(s.transactions).where(eq(s.transactions.id, id))).removedAt;
    expect(Date.parse((await read(before.id)) ?? "")).toBeGreaterThanOrEqual(started - 60_000);
    expect(new Date((await read(dated.id)) ?? "").toISOString()).toBe("2026-12-20T12:00:00.000Z");
    expect(await read(live.id)).toBeNull();
  });

  test("every column of a stored row except removed and superseded_by_id refuses changes, even by the owner", async () => {
    const changes: Record<string, string> = {
      id: "gen_random_uuid()",
      user_id: `'${userB}'`,
      account_id: "gen_random_uuid()",
      provider: "'other'",
      provider_transaction_id: "'other'",
      amount_cents: "amount_cents + 1",
      currency: "'EUR'",
      authorized_date: "authorized_date + 1",
      posted_date: "posted_date + 1",
      pending: "not pending",
      pending_transaction_id: "'other'",
      merchant: "'other'",
      named_account: "'Venmo balance'",
      counterparty: "'other'",
      bank_category: "'OTHER'",
      authorized_at: "now()",
      raw: `'{"other": 1}'::jsonb`,
      created_at: "created_at - interval '1 day'",
      version: "version + 10",
      needs_attention: "'other'",
    };
    const columns = Object.values(getTableColumns(s.transactions)).map((c) => c.name);
    expect(Object.keys(changes).sort()).toEqual(columns.filter((c) => c !== "removed" && c !== "superseded_by_id" && c !== "removed_at").sort());
    for (const [column, value] of Object.entries(changes)) {
      const msg = await errorOf(db.execute(sql.raw(`update transactions set ${column} = ${value} where id = '${a.ticketsId}'`)));
      expect(msg, column).toMatch(/stored as they came in/);
    }
  });

  test("history is append-only for the app", async () => {
    expect(await errorOf(withUser(db, userA, (tx) => tx.update(s.labelEvents).set({ entity: "x" })))).toMatch(/permission denied/);
    expect(await errorOf(withUser(db, userA, (tx) => tx.delete(s.labelEvents)))).toMatch(/permission denied/);
  });

  test("a request's user doesn't leak onto the next query on the same connection", async () => {
    await withUser(db, userA, (tx) => tx.execute(sql`select 1`));
    const [r] = await db.execute(sql`select current_user as role, coalesce(current_setting('app.user_id', true), '') as uid`);
    expect(r?.uid).toBe("");
    expect(r?.role).not.toBe("tab_app");
  });

  test("withUser refuses a user id that isn't a uuid", async () => {
    await expect(withUser(db, "1' or '1'='1", async () => 1)).rejects.toThrow(/not a uuid/);
  });

  test("K5 I1 the tests run as a Neon-like owner (not a superuser, bypasses RLS), and user work as tab_app, which doesn't", async () => {
    const roles = sql`select rolsuper as super, rolbypassrls as bypass from pg_roles where rolname = current_user`;
    const [owner] = await db.execute<{ super: boolean; bypass: boolean }>(roles);
    expect(owner).toEqual({ super: false, bypass: true });
    const [app] = await withUser(db, userB, (tx) => tx.execute<{ super: boolean; bypass: boolean }>(roles));
    expect(app).toEqual({ super: false, bypass: false });
  });

  test("the owner (the sync job) reads every user's Plaid items and tokens; the app never can", async () => {
    // Blake has a Plaid item too, from the collision test above.
    const rows = await db.select({ userId: s.plaidItems.userId, token: s.plaidItems.accessTokenEncrypted }).from(s.plaidItems);
    expect(new Set(rows.map((r) => r.userId))).toEqual(new Set([userA, userB]));
    expect(rows.every((r) => r.token?.startsWith("v1."))).toBe(true);
  });

  test("every table with user data has user_id, row-level security and a policy", async () => {
    const tables = await db.execute<{ name: string; rls: boolean; forced: boolean; policies: number; has_user_id: boolean }>(sql`
      select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
        (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
        exists (select 1 from information_schema.columns col where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'user_id') as has_user_id
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`);
    const notData = new Set(["users", ...authOnlyTables]);
    const data = tables.filter((t) => !notData.has(t.name));
    expect(data.map((t) => t.name).sort()).toEqual(dataTables.map(getTableName).sort());
    for (const t of data) {
      // Not FORCEd: the owner (migrations, Better Auth, the sync job) works across users.
      expect(t, t.name).toMatchObject({ rls: true, forced: false, policies: 1, has_user_id: true });
    }
    expect(tables.find((t) => t.name === "users")).toMatchObject({ rls: true, policies: 1 });
    // Every Drizzle data table declares user_id too, so app code can't forget it.
    for (const table of dataTables) expect(Object.keys(getTableColumns(table)), getTableName(table)).toContain("userId");
  });
});
