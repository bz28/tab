/**
 * Loads the made-up December into Plaid's sandbox and records what
 * /transactions/sync sends back, for the tests that must not touch the network.
 *
 *   pnpm --filter @tab/web plaid:december
 *
 * Needs PLAID_CLIENT_ID and PLAID_SECRET (sandbox) in apps/web/.env.local.
 * For each bank it makes a sandbox login (user_custom, our rows), pulls every
 * page, writes src/lib/server/plaid/recorded/december.json, then removes the
 * login again. The recording holds Plaid's fake sandbox ids and rows only:
 * no access token, no request id.
 */
import { writeFileSync } from "node:fs";
import { PlaidClient } from "plaid";

import { CHASE, customUser, VENMO } from "../src/test/sandbox-december";

process.loadEnvFile(new URL("../.env.local", import.meta.url));
const { PLAID_CLIENT_ID: clientId, PLAID_SECRET: secret } = process.env;
if (!clientId || !secret) throw new Error("PLAID_CLIENT_ID and PLAID_SECRET (sandbox) are needed in apps/web/.env.local");
const plaid = new PlaidClient({ clientId, secret, environment: "https://sandbox.plaid.com", logging: { silent: true } });
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function record(institution: typeof CHASE | typeof VENMO) {
  const { public_token } = await plaid.sandbox.createPublicToken({
    institution_id: institution,
    initial_products: ["transactions"],
    options: { override_username: "user_custom", override_password: customUser(institution, today), transactions: { days_requested: 730 } },
  });
  const { access_token } = await plaid.item.exchangePublicToken({ public_token });
  try {
    // A new login's rows take a few seconds to appear (Plaid can say "complete" before they do): wait for both.
    for (let wait = 0; ; wait++) {
      const first = await plaid.transactions.sync({ access_token, count: 1 }).catch(() => null); // PRODUCT_NOT_READY at first
      if (first?.transactions_update_status === "HISTORICAL_UPDATE_COMPLETE" && first.added.length > 0) break;
      if (wait === 60) throw new Error("the sandbox never sent the rows");
      await sleep(1000);
    }
    const pages = [];
    let cursor: string | undefined;
    do {
      const { request_id: _drop, transactions_update_status: _status, ...page } = await plaid.transactions.sync({ access_token, count: 10, ...(cursor ? { cursor } : {}) });
      pages.push(page);
      cursor = page.next_cursor;
    } while (pages.at(-1)?.has_more);
    return { institution, pages };
  } finally {
    await plaid.item.remove({ access_token });
  }
}

// On failure print only Plaid's error code: the SDK's error holds the request, access token and all.
const banks = await Promise.all([record(CHASE), record(VENMO)]).catch((error: { body?: { error_code?: string } }) => {
  console.error(`Plaid refused: ${error.body?.error_code ?? "unknown error"}`);
  process.exit(1);
});
const out = new URL("../src/lib/server/plaid/recorded/december.json", import.meta.url);
writeFileSync(out, `${JSON.stringify({ recordedOn: today, banks }, null, 2)}\n`);
console.log(`Recorded ${banks.map((b) => `${b.institution}: ${b.pages.reduce((n, p) => n + p.added.length, 0)} rows in ${b.pages.length} pages`).join(", ")}`);
