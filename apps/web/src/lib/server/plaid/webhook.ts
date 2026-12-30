import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";

import { PlaidApiError, type WebhookKey } from "./api";

/** Plaid signs a webhook within seconds of sending it; anything older is refused (a replay). */
const MAX_AGE_SECONDS = 5 * 60;

/**
 * Whether a webhook really came from Plaid (F3), per Plaid's webhook
 * verification: the Plaid-Verification header is a JWT signed ES256 by a key
 * Plaid publishes (fetched by its key id), issued in the last 5 minutes, whose
 * request_body_sha256 claim is the SHA-256 of the exact body received. Any
 * missing or wrong piece is a no, and the caller does nothing.
 */
export async function isFromPlaid(
  body: string,
  header: string | null,
  getKey: (kid: string) => Promise<WebhookKey>,
  nowSeconds: number,
): Promise<boolean> {
  if (!header) return false;
  try {
    const { alg, kid } = decodeProtectedHeader(header);
    if (alg !== "ES256" || typeof kid !== "string" || kid === "") return false;
    const jwk = await getKey(kid);
    if (jwk.expired_at !== null && jwk.expired_at <= nowSeconds) return false;
    const key = await importJWK({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, "ES256");
    const { payload } = await jwtVerify(header, key, {
      algorithms: ["ES256"],
      maxTokenAge: MAX_AGE_SECONDS,
      currentDate: new Date(nowSeconds * 1000),
    });
    const claimed = payload.request_body_sha256;
    if (typeof claimed !== "string") return false;
    const actual = createHash("sha256").update(body, "utf8").digest("hex");
    return claimed.length === actual.length && timingSafeEqual(Buffer.from(claimed), Buffer.from(actual));
  } catch {
    return false;
  }
}

/** What a verified webhook asks Tab to do. */
export type WebhookAction = { kind: "sync"; plaidItemId: string } | { kind: "login_required"; plaidItemId: string } | { kind: "none" };

/** Plaid's webhook body, read for the two things Tab acts on: new data (sync), and a login that needs renewing (E9). */
export function webhookAction(body: string): WebhookAction {
  let parsed: { webhook_type?: unknown; webhook_code?: unknown; item_id?: unknown; error?: { error_code?: unknown } | null };
  try {
    parsed = JSON.parse(body);
  } catch {
    return { kind: "none" };
  }
  const { webhook_type: type, webhook_code: code, item_id: plaidItemId } = parsed;
  if (typeof plaidItemId !== "string") return { kind: "none" };
  // New rows, the first pull's progress included. Plaid's older INITIAL_UPDATE, HISTORICAL_UPDATE and DEFAULT_UPDATE come
  // alongside it with the same news; acting on them too would run two syncs per update.
  if (type === "TRANSACTIONS" && code === "SYNC_UPDATES_AVAILABLE") return { kind: "sync", plaidItemId };
  if (type === "ITEM" && code === "ERROR" && parsed.error?.error_code === "ITEM_LOGIN_REQUIRED") return { kind: "login_required", plaidItemId };
  if (type === "ITEM" && code === "LOGIN_REPAIRED") return { kind: "sync", plaidItemId };
  return { kind: "none" };
}

/**
 * Plaid's signing keys by key id. A key is fetched again after an hour, so one
 * Plaid rotated out (its expired_at set) stops being accepted. A key id Plaid
 * says it doesn't know is remembered for a minute, and at most 10 such lookups
 * run a minute in all, so junk pings can't make Tab call Plaid over and over.
 * Any other failure (a timeout, Plaid down) isn't remembered: the next real
 * ping tries again, and a key Tab already had keeps working meanwhile. Real
 * keys are never pushed out by junk.
 */
export function keyCache(clock: () => number = Date.now) {
  const known = new Map<string, { key: WebhookKey; at: number }>();
  const unknown = new Map<string, number>();
  const lookups: number[] = [];
  const KEEP_MS = 60 * 60 * 1000;
  const MINUTE = 60 * 1000;
  const MAX_UNKNOWN_LOOKUPS = 10;
  return async (kid: string, fetchKey: (kid: string) => Promise<WebhookKey>): Promise<WebhookKey> => {
    const now = clock();
    const cached = known.get(kid);
    if (cached && now - cached.at < KEEP_MS) return cached.key;
    const refusedAt = unknown.get(kid);
    if (refusedAt !== undefined && now - refusedAt < MINUTE) throw new Error("unknown key id");
    // A kid Tab has never had a key for counts against the minute's budget.
    if (!cached) {
      while (lookups.length && now - (lookups[0] ?? 0) >= MINUTE) lookups.shift();
      if (lookups.length >= MAX_UNKNOWN_LOOKUPS) throw new Error("too many key lookups");
      lookups.push(now);
    }
    try {
      const key = await fetchKey(kid);
      known.set(kid, { key, at: now });
      unknown.delete(kid);
      return key;
    } catch (error) {
      if (error instanceof PlaidApiError && error.code === "INVALID_WEBHOOK_VERIFICATION_KEY_ID") {
        known.delete(kid);
        if (unknown.size >= 100) unknown.clear();
        unknown.set(kid, now);
        throw error;
      }
      // Plaid unreachable: a key Tab already had (an hour old) still checks its own pings; its expired_at check still runs.
      if (cached) return cached.key;
      throw error;
    }
  };
}
