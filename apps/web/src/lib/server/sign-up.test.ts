import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { type Db, schema } from "@tab/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

/**
 * Sign-up against a real database: the invite code is checked in a POST body
 * and never lands in a URL or in storage. (The passkey ceremony itself needs a
 * browser authenticator; the e2e helper covers that.)
 */

// vitest.config.ts always sets a fake DATABASE_URL for the sweep; the real one, if any, is here.
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL || undefined);
const ORIGIN = "http://localhost:3000";
const CODE = "fake-invite-code-0123456789"; // vitest.config.ts sets SIGNUP_CODE to this fake code
const EMAIL = "demo-signup@example.com";

describe.skipIf(!serverUrl)("I5 sign-up keeps the invite code secret", () => {
  let drop: () => Promise<void>;
  let db: Db;
  let handle: (req: Request) => Promise<Response>;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    drop = t.drop;
    db = t.db;
    process.env.DATABASE_URL = t.url; // before the app's database and auth are first built
    const route = await import("@/app/api/auth/[...all]/route");
    handle = async (req) => (req.method === "GET" ? route.GET(req) : route.POST(req));
  });
  afterAll(() => drop?.());

  const send = (path: string, init: { method: string; body?: unknown; cookie?: string }) =>
    handle(
      new Request(`${ORIGIN}/api/auth/${path}`, {
        method: init.method,
        headers: { origin: ORIGIN, "content-type": "application/json", ...(init.cookie ? { cookie: init.cookie } : {}) },
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      }),
    );

  test("I5 the invite code is in no URL, cookie or database row; the email is in no URL or cookie", async () => {
    const started = await send("sign-up/start", { method: "POST", body: { name: "Demo", email: EMAIL, code: CODE } });
    expect(started.status).toBe(200);
    const setCookie = started.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/signup_ticket=/);
    expect(setCookie).not.toContain(CODE);
    expect(decodeURIComponent(setCookie)).not.toContain(EMAIL);
    const cookie = setCookie.split(";")[0] ?? "";

    // Step 2 needs nothing in the URL: the ticket rides in the cookie.
    const options = await send("passkey/generate-register-options", { method: "GET", cookie });
    expect(options.status).toBe(200);
    expect((await options.json()).user).toMatchObject({ name: EMAIL, displayName: "Demo" });

    const rows = await db.select().from(schema.verifications);
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(CODE);
  });

  test("I5 without the started ticket, or with a forged one, no passkey can be registered", async () => {
    expect((await send("passkey/generate-register-options", { method: "GET" })).status).toBe(403);
    const forged = "better-auth.signup_ticket=00000000-0000-0000-0000-000000000000.bad-signature";
    expect((await send("passkey/generate-register-options", { method: "GET", cookie: forged })).status).toBe(403);
  });
});
