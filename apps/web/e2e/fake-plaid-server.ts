/**
 * A stand-in for Plaid's API during the end-to-end tests, so they never touch
 * the network or need Plaid keys. The app reaches it through PLAID_BASE_URL
 * (playwright.config.ts). It answers the calls the Accounts screen makes:
 * revoking a login when you disconnect, and a link token for Plaid's window.
 *
 * It also plays a whole connection the way Plaid does it for a real bank
 * (L1, L2): the one-time token swaps for an access token, the first syncs say
 * the history isn't ready yet, and once a test says so (`/e2e/release`) the
 * rows are there and Plaid's signed ping (`/e2e/sign` signs one with this
 * fake's own key, which it publishes like Plaid's) tells the app to sync.
 * A login whose token is DOWN_TOKEN gets Plaid's 500 on every call, for
 * the tests of a failed sync and of disconnecting with Plaid down (L7, L10).
 * Every name, id and token here is made up.
 */
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const port = Number(process.argv[2] ?? 3199);
const KID = "e2e-fake-key";
const { publicKey, privateKey } = await generateKeyPair("ES256");
const jwk = await exportJWK(publicKey);

/** The fake bank's one account, as Plaid lists it. */
const accounts = [
  { account_id: "e2e-live-checking", name: "Test Checking", mask: "5150", official_name: null, type: "depository", subtype: "checking", balances: { iso_currency_code: "USD" } },
];

/** The access token of a login whose every call fails as if Plaid were down (seed-accounts.ts's plaidDown). */
const DOWN_TOKEN = "access-sandbox-e2e-down";

/** Each connection: whether its history is ready yet. */
const ready = new Map<string, boolean>();

/** Yesterday in New York, so the rows land in Home's "this month" whatever day the tests run (bar the 1st). */
function yesterday(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const day = new Date(`${today}T12:00:00Z`);
  if (day.getUTCDate() > 1) day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

const row = (id: string, name: string, amount: number, detailed: string) => ({
  transaction_id: `${id}-${Math.random().toString(36).slice(2)}`,
  account_id: "e2e-live-checking",
  amount,
  iso_currency_code: "USD",
  date: yesterday(),
  authorized_date: yesterday(),
  pending: false,
  pending_transaction_id: null,
  merchant_name: name,
  name,
  counterparties: [],
  logo_url: null,
  personal_finance_category: { primary: detailed.split("_").slice(0, -1).join("_"), detailed, confidence_level: "HIGH" },
});

createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const reply = (status: number, json: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    // Anything the fake can't answer (a body that isn't JSON, a failed signature) is Plaid's 5xx, never a hung request.
    const answer = async () => {
      if (req.method === "GET") return reply(200, { ok: true }); // Playwright's readiness check
      const input = (body ? JSON.parse(body) : {}) as Record<string, string | undefined>;
      const token = input.access_token ?? "";
      // A login the tests point at Plaid being down (DOWN_TOKEN): every call for it fails as Plaid's 5xx does.
      if (token === DOWN_TOKEN) return reply(500, { error_type: "API_ERROR", error_code: "INTERNAL_SERVER_ERROR", error_message: "fake outage", request_id: "fake" });
      switch (req.url) {
        case "/item/remove":
          return reply(200, { request_id: "fake" });
        case "/link/token/create":
          return reply(200, { link_token: "link-sandbox-e2e-fake", expiration: "2026-12-31T00:00:00Z", request_id: "fake" });
        case "/item/public_token/exchange": {
          const id = (input.public_token ?? "").replace(/^public-sandbox-/, "");
          ready.set(`access-sandbox-${id}`, false);
          return reply(200, { access_token: `access-sandbox-${id}`, item_id: `item-${id}`, request_id: "fake" });
        }
        case "/item/get":
          return reply(200, { item: { institution_id: "ins_e2e_test", institution_name: "Test Bank" }, request_id: "fake" });
        case "/institutions/get_by_id":
          return reply(200, { institution: { institution_id: "ins_e2e_test", name: "Test Bank" }, request_id: "fake" });
        case "/accounts/get":
          return reply(200, { accounts, request_id: "fake" });
        case "/transactions/sync": {
          if (!ready.get(token)) {
            // Right after connecting, a real bank's history isn't there yet.
            return reply(200, { added: [], modified: [], removed: [], accounts, next_cursor: "", has_more: false, transactions_update_status: "NOT_READY", request_id: "fake" });
          }
          const first = !input.cursor;
          const added = first ? [row("e2e-coffee", "Test Coffee Bar", 6.5, "FOOD_AND_DRINK_COFFEE"), row("e2e-ride", "Test Rides", 18.25, "TRANSPORTATION_TAXIS_AND_RIDE_SHARES")] : [];
          return reply(200, { added, modified: [], removed: [], accounts, next_cursor: "e2e-done", has_more: false, transactions_update_status: "HISTORICAL_UPDATE_COMPLETE", request_id: "fake" });
        }
        case "/webhook_verification_key/get":
          return reply(200, { key: { ...jwk, alg: "ES256", kid: KID, use: "sig", created_at: 0, expired_at: null }, request_id: "fake" });
        // The tests' own controls (Plaid has nothing like these).
        case "/e2e/release":
          ready.set(token, true);
          return reply(200, { ok: true });
        case "/e2e/sign": {
          const sha = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.body ?? ""))).toString("hex");
          const jwt = await new SignJWT({ request_body_sha256: sha }).setProtectedHeader({ alg: "ES256", kid: KID, typ: "JWT" }).setIssuedAt().sign(privateKey);
          return reply(200, { jwt });
        }
      }
      reply(400, { error_type: "INVALID_REQUEST", error_code: "NOT_FAKED", error_message: "the e2e fake Plaid doesn't answer this", request_id: "fake" });
    };
    answer().catch(() => reply(500, { error_type: "API_ERROR", error_code: "INTERNAL_SERVER_ERROR", error_message: "the e2e fake Plaid failed", request_id: "fake" }));
  });
}).listen(port);
