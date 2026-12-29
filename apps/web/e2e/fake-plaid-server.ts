/**
 * A stand-in for Plaid's API during the end-to-end tests, so they never touch
 * the network or need Plaid keys. The app reaches it through PLAID_BASE_URL
 * (playwright.config.ts). It answers the calls the Accounts screen makes:
 * revoking a login when you disconnect, and a link token for Plaid's window.
 */
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 3199);

createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const reply = (status: number, json: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    if (req.method === "GET") return reply(200, { ok: true }); // Playwright's readiness check
    if (req.url === "/item/remove") return reply(200, { request_id: "fake" });
    if (req.url === "/link/token/create") return reply(200, { link_token: "link-sandbox-e2e-fake", expiration: "2026-12-31T00:00:00Z", request_id: "fake" });
    reply(400, { error_type: "INVALID_REQUEST", error_code: "NOT_FAKED", error_message: "the e2e fake Plaid doesn't answer this", request_id: "fake" });
  });
}).listen(port);
