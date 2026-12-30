import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { oauthRedirectUri, PLAID_TIMEOUT_SECONDS, plaidFromEnv, TIMEOUT } from "./api";

describe("OAuth banks' way back (redirect_uri)", () => {
  test("K3 an https AUTH_URL comes back to its Accounts screen", () => {
    expect(oauthRedirectUri({ AUTH_URL: "https://tab.example.com", PLAID_ENV: "production" })).toBe("https://tab.example.com/accounts");
    expect(oauthRedirectUri({ AUTH_URL: "https://tab.example.com/", PLAID_ENV: "sandbox" })).toBe("https://tab.example.com/accounts");
  });

  test("K3 plain-http AUTH_URL (local dev) sends none, since Plaid takes only https", () => {
    expect(oauthRedirectUri({ AUTH_URL: "http://localhost:3000", PLAID_ENV: "sandbox" })).toBeUndefined();
    expect(oauthRedirectUri({ PLAID_ENV: "sandbox" })).toBeUndefined();
  });

  test("K3 production with a plain-http AUTH_URL is a setup mistake, refused", () => {
    expect(() => oauthRedirectUri({ AUTH_URL: "http://tab.example.com", PLAID_ENV: "production" })).toThrow(/https AUTH_URL/);
  });
});

describe("the link token Tab asks Plaid for", () => {
  // A stand-in for Plaid's /link/token/create that keeps what it was sent. Fake keys only.
  const bodies: Record<string, unknown>[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      bodies.push(JSON.parse(body) as Record<string, unknown>);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ link_token: "link-sandbox-fake", expiration: "2026-12-31T00:00:00Z", request_id: "fake" }));
    });
  });
  let baseUrl = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const env = (more: Record<string, string>) => ({ PLAID_CLIENT_ID: "fake-client", PLAID_SECRET: "fake-secret", PLAID_ENV: "sandbox", PLAID_BASE_URL: baseUrl, ...more });

  test("K3 carries redirect_uri and the webhook from env, for a new bank and for signing in again", async () => {
    const plaid = plaidFromEnv(env({ AUTH_URL: "https://tab.example.com", PLAID_WEBHOOK_URL: "https://tab.example.com/api/plaid/webhook" }));
    bodies.length = 0;
    await plaid.createLinkToken({ userId: "00000000-0000-4000-8000-000000000001" });
    await plaid.createLinkToken({ userId: "00000000-0000-4000-8000-000000000001", accessToken: "access-sandbox-fake" });
    for (const body of bodies) {
      expect(body.redirect_uri).toBe("https://tab.example.com/accounts");
      expect(body.webhook).toBe("https://tab.example.com/api/plaid/webhook");
    }
    expect(bodies).toHaveLength(2);
  });

  test("K3 locally (http AUTH_URL, no webhook) it sends neither", async () => {
    bodies.length = 0;
    await plaidFromEnv(env({ AUTH_URL: "http://localhost:3000" })).createLinkToken({ userId: "00000000-0000-4000-8000-000000000001" });
    expect(bodies[0]).not.toHaveProperty("redirect_uri");
    expect(bodies[0]).not.toHaveProperty("webhook");
  });
});

describe("a Plaid that doesn't answer", () => {
  // A stand-in for Plaid that takes the request and never replies.
  const held: import("node:http").ServerResponse[] = [];
  const server = createServer((_req, res) => void held.push(res));
  let baseUrl = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    for (const res of held) res.destroy();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("E13 a call that takes longer than its limit stops with TIMEOUT, so one slow bank can't hold the daily sync", async () => {
    expect(PLAID_TIMEOUT_SECONDS).toBeLessThanOrEqual(30);
    const plaid = plaidFromEnv({ PLAID_CLIENT_ID: "fake-client", PLAID_SECRET: "fake-secret", PLAID_ENV: "sandbox", PLAID_BASE_URL: baseUrl }, 1);
    const started = Date.now();
    await expect(plaid.syncTransactions("access-sandbox-fake", null)).rejects.toMatchObject({ name: "PlaidApiError", code: TIMEOUT });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
