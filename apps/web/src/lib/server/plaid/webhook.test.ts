import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, test } from "vitest";

import { PlaidApiError, type WebhookKey } from "./api";
import { isFromPlaid, keyCache, webhookAction } from "./webhook";

/** F3: only pings signed by Plaid start anything. Plaid's signing is played by a key made here. */

const NOW = 1_798_500_000; // a fixed moment, Dec 2026
const body = JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "fake-item-1" });
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

let plaidKey: CryptoKey;
let otherKey: CryptoKey;
let jwk: WebhookKey;
const getKey = async (kid: string) => {
  if (kid !== "kid-1") throw new Error("unknown key");
  return jwk;
};
const sign = (claims: Record<string, unknown>, key = plaidKey, iat = NOW) =>
  new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: "kid-1", typ: "JWT" }).setIssuedAt(iat).sign(key);

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  plaidKey = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey;
  const pub = await exportJWK(pair.publicKey);
  jwk = { alg: "ES256", crv: pub.crv!, kid: "kid-1", kty: pub.kty!, use: "sig", x: pub.x!, y: pub.y!, expired_at: null };
});

describe("F3 a fake new-data ping that didn't come from Plaid is ignored", () => {
  test("F3 a ping Plaid signed, for exactly this body, is accepted", async () => {
    expect(await isFromPlaid(body, await sign({ request_body_sha256: sha(body) }), getKey, NOW + 10)).toBe(true);
  });

  test("F3 no signature, garbage, or the wrong algorithm: ignored", async () => {
    expect(await isFromPlaid(body, null, getKey, NOW)).toBe(false);
    expect(await isFromPlaid(body, "not-a-jwt", getKey, NOW)).toBe(false);
    const unsigned = `${Buffer.from(JSON.stringify({ alg: "none", kid: "kid-1" })).toString("base64url")}.${Buffer.from(JSON.stringify({ iat: NOW, request_body_sha256: sha(body) })).toString("base64url")}.`;
    expect(await isFromPlaid(body, unsigned, getKey, NOW)).toBe(false);
    const hmac = await new SignJWT({ request_body_sha256: sha(body) }).setProtectedHeader({ alg: "HS256", kid: "kid-1" }).setIssuedAt(NOW).sign(new TextEncoder().encode("x".repeat(32)));
    expect(await isFromPlaid(body, hmac, getKey, NOW)).toBe(false);
  });

  test("F3 signed by someone else's key: ignored", async () => {
    expect(await isFromPlaid(body, await sign({ request_body_sha256: sha(body) }, otherKey), getKey, NOW)).toBe(false);
  });

  test("F3 a real signature over a different body: ignored", async () => {
    const forged = body.replace("fake-item-1", "fake-item-2");
    expect(await isFromPlaid(forged, await sign({ request_body_sha256: sha(body) }), getKey, NOW)).toBe(false);
    expect(await isFromPlaid(body, await sign({}), getKey, NOW)).toBe(false);
  });

  test("F3 an old signature (a replay) or a rotated-out key: ignored", async () => {
    const header = await sign({ request_body_sha256: sha(body) });
    expect(await isFromPlaid(body, header, getKey, NOW + 5 * 60 + 1)).toBe(false);
    const expired = { ...jwk, expired_at: NOW - 1 };
    expect(await isFromPlaid(body, header, async () => expired, NOW)).toBe(false);
  });

  test("F3 what a verified ping asks for: a sync, a sign-in again (E9), or nothing", () => {
    expect(webhookAction(body)).toEqual({ kind: "sync", plaidItemId: "fake-item-1" });
    expect(webhookAction(JSON.stringify({ webhook_type: "ITEM", webhook_code: "ERROR", item_id: "i", error: { error_code: "ITEM_LOGIN_REQUIRED" } }))).toEqual({ kind: "login_required", plaidItemId: "i" });
    expect(webhookAction(JSON.stringify({ webhook_type: "ITEM", webhook_code: "LOGIN_REPAIRED", item_id: "i" }))).toEqual({ kind: "sync", plaidItemId: "i" });
    // L2 Plaid's older pings come alongside SYNC_UPDATES_AVAILABLE with the same news: one sync per update, not two.
    for (const code of ["INITIAL_UPDATE", "HISTORICAL_UPDATE", "DEFAULT_UPDATE"]) {
      expect(webhookAction(JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: code, item_id: "i" }))).toEqual({ kind: "none" });
    }
    expect(webhookAction(JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "RECURRING_TRANSACTIONS_UPDATE", item_id: "i" }))).toEqual({ kind: "none" });
    expect(webhookAction("not json")).toEqual({ kind: "none" });
  });
});

describe("F3 Plaid's signing keys", () => {
  test("F3 a key is fetched again after an hour, so one Plaid rotated out stops working", async () => {
    let now = 0;
    const keys = keyCache(() => now);
    let fetched = 0;
    const fetchKey = async () => ({ ...jwk, expired_at: fetched++ === 0 ? null : 1 });
    expect((await keys("kid-1", fetchKey)).expired_at).toBeNull();
    now = 59 * 60 * 1000;
    expect((await keys("kid-1", fetchKey)).expired_at).toBeNull();
    now = 61 * 60 * 1000;
    expect((await keys("kid-1", fetchKey)).expired_at).toBe(1);
    expect(fetched).toBe(2);
  });

  const UNKNOWN = () => new PlaidApiError("INVALID_WEBHOOK_VERIFICATION_KEY_ID");

  test("F3 a key id Plaid doesn't know is asked about once a minute at most", async () => {
    let now = 0;
    const keys = keyCache(() => now);
    let asked = 0;
    const unknown = async (): Promise<WebhookKey> => {
      asked++;
      throw UNKNOWN();
    };
    for (let i = 0; i < 5; i++) await expect(keys("junk", unknown)).rejects.toThrow();
    expect(asked).toBe(1);
    now = 61 * 1000;
    await expect(keys("junk", unknown)).rejects.toThrow();
    expect(asked).toBe(2);
  });

  test("F3 a flood of fresh junk key ids makes at most 10 Plaid calls a minute, and never pushes out the real key", async () => {
    let now = 0;
    const keys = keyCache(() => now);
    let asked = 0;
    const lookup = async (kid: string): Promise<WebhookKey> => {
      asked++;
      if (kid === "kid-1") return jwk;
      throw UNKNOWN();
    };
    await keys("kid-1", lookup);
    asked = 0;
    now = 61 * 1000; // a fresh minute's budget
    for (let i = 0; i < 200; i++) await expect(keys(`junk-${i}`, lookup)).rejects.toThrow();
    expect(asked).toBe(10);
    expect(await keys("kid-1", lookup)).toEqual(jwk);
    expect(asked).toBe(10); // still cached
  });

  test("F3 Plaid being unreachable isn't remembered as an unknown key, and a key Tab had keeps working", async () => {
    let now = 0;
    const keys = keyCache(() => now);
    let down = true;
    const flaky = async (): Promise<WebhookKey> => {
      if (down) throw new PlaidApiError("NETWORK");
      return jwk;
    };
    await expect(keys("kid-1", flaky)).rejects.toThrow();
    down = false;
    expect(await keys("kid-1", flaky)).toEqual(jwk); // asked again at once
    now = 61 * 60 * 1000;
    down = true;
    expect(await keys("kid-1", flaky)).toEqual(jwk); // an hour on, Plaid down: the key it had still works
  });
});
