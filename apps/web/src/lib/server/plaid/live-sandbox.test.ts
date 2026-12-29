import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { type Db, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { PlaidClient } from "plaid";
import { isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { CHASE, customUser, sandboxRows, VENMO } from "@/test/sandbox-december";
import { plaidFromEnv } from "./api";
import { connect, disconnect } from "./items";
import { type SyncDeps, syncItem } from "./sync";

/**
 * The real sync against Plaid's sandbox (its fake bank), loaded with the
 * made-up December. Runs only where sandbox keys are in apps/web/.env.local
 * (locally); CI runs the same stories on the recorded copy (recorded.test.ts).
 */

const envFile = new URL("../../../../.env.local", import.meta.url);
const local = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
const keys = local.PLAID_CLIENT_ID && local.PLAID_SECRET && local.PLAID_ENV === "sandbox" ? local : undefined;
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 4).toString("base64"); // a fake test key
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

describe.skipIf(!keys || !serverUrl)("live: Plaid's sandbox", { timeout: 120_000 }, () => {
  let db: Db;
  let drop: () => Promise<void>;
  let deps: SyncDeps;
  let sandbox: PlaidClient;
  let userId: string;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
    deps = { db, plaid: plaidFromEnv(keys), tokenKey: KEY };
    sandbox = new PlaidClient({ clientId: keys!.PLAID_CLIENT_ID, secret: keys!.PLAID_SECRET, environment: "https://sandbox.plaid.com", logging: { silent: true } });
    const [user] = await db.insert(s.users).values({ name: "Demo", email: "demo-live@example.com" }).returning();
    userId = user!.id;
  });
  afterAll(() => drop?.());

  test("F1 Venmo is in Plaid's list of supported institutions, with transactions", async () => {
    const { institution } = await sandbox.institutions.getById({ institution_id: VENMO, country_codes: ["US"] });
    expect(institution.name).toMatch(/Venmo/);
    expect(institution.products).toContain("transactions");
  });

  test("F2 E8 E9 F4 connect the December's Chase, sync every row, lose the login, then disconnect", async () => {
    const { public_token } = await sandbox.sandbox.createPublicToken({
      institution_id: CHASE,
      initial_products: ["transactions"],
      options: { override_username: "user_custom", override_password: customUser(CHASE, today), transactions: { days_requested: 730 } },
    });
    const connected = await connect(deps, userId, public_token);
    if (!("itemId" in connected)) throw new Error("refused as a duplicate");
    const { itemId } = connected;
    const expected = sandboxRows(today).filter((r) => r.accountId !== "venmo").length;
    // Current rows: Plaid's sandbox often re-sends its rows as "modified" once its history pass ends, which makes new versions (E7).
    const count = async () => (await withUser(db, userId, (tx) => tx.select({ id: s.transactions.id }).from(s.transactions).where(isNull(s.transactions.supersededById)))).length;
    // A new login's rows take a few seconds to show up at Plaid.
    for (let i = 0; i < 40 && (await count()) < expected; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      await syncItem(deps, itemId);
    }
    expect(await count()).toBe(expected);
    expect(await syncItem(deps, itemId)).toMatchObject({ status: "ok", added: 0, modified: 0, removed: 0 });

    // E9: the bank asks for the login again.
    const [stored] = await db.select({ token: s.plaidItems.accessTokenEncrypted }).from(s.plaidItems);
    const { decryptToken } = await import("@tab/db");
    await sandbox.sandbox.resetItemLogin({ access_token: decryptToken(stored!.token!, KEY) });
    expect(await syncItem(deps, itemId)).toEqual({ status: "login_required" });
    expect(await count()).toBe(expected);

    // F4: disconnect and delete; Plaid's access is gone.
    expect(await disconnect(deps, userId, itemId, "delete")).toBe(true);
    expect(await withUser(db, userId, (tx) => tx.select().from(s.transactions))).toEqual([]);
  });
});
