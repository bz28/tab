# Bank sync (Plaid)

How your bank, card and Venmo rows get into Tab. Plaid connects to the bank (read-only); Tab keeps every row exactly as Plaid sent it (rule 1), adds a new version when the bank edits one, and moves your labels along when a pending charge posts. The access token Plaid hands out never leaves the server.

```mermaid
flowchart LR
  B["Accounts screen"] -->|"link-token"| LT["Plaid's window opens"]
  LT -->|"public token"| X["/api/plaid/exchange<br/>swap, encryptToken"] --> I[("plaid_items")]
  P["Plaid ping (signed)"] --> WH["/api/plaid/webhook<br/>isFromPlaid"] --> S
  D["Vercel Cron, daily"] --> DS["/api/plaid/daily-sync<br/>CRON_SECRET"] --> S
  I --> S["syncItem<br/>/transactions/sync, every page"]
  S -->|"as the user, one transaction"| R[("rows: added, new versions,<br/>removed")]
  S --> C["carry labels<br/>pending → posted, old → new version"]
```

- `api.ts` — the Plaid calls Tab makes, behind `PlaidApi` (tests use a fake bank); errors carry only Plaid's error code. Every link token carries `PLAID_WEBHOOK_URL` and, when `AUTH_URL` is https, `redirect_uri` = `AUTH_URL/accounts` (`oauthRedirectUri`), where OAuth banks send you back; the Accounts screen reopens Plaid's window there (`components/accounts/plaid-resume.ts`, K3).
- `map.ts` — the row's `bank_category` is Plaid's main category; the finer one stays in `raw` and is read in the database on load (`personal_finance_category.detailed`, like the logo). `plaidAmountToCents` (Plaid's dollars, money out positive → Tab's cents, money out negative, from the number's text, E10), `rowFromPlaid`, `accountFromPlaid` (last four digits only). A row whose amount isn't whole cents (Plaid's dynamic sandbox sends 37.474327) or has no currency is stored as sent with `needs_attention`, no amount, out of every total, and named on the Accounts screen; it never stalls the sync or gets rounded.
- `fees.ts` — F5: a Venmo row named as the instant transfer fee is filed under `BANK_FEES`, which lands in Fees (made, and mapped through the write path as the sync, only if you haven't mapped `BANK_FEES` yourself).
- `status.ts` — what the screens poll to stay current (`freshness`: one stamp that changes with any row, label, history entry or sync, and the logins still `pulling` their history), and rows per account for Accounts; `/api/plaid/status` serves it (L1). `syncNow` in `items.ts` is Accounts' Retry (`/api/plaid/sync`, yours only, L2).
- `sync.ts` — `syncItem`: pages until `has_more` is false and restarts from the first cursor if Plaid says the data changed mid-paging (E8); removals, then new rows and new versions, then pending → posted (E2, E3). A new version gets the old one's labels before the old one is marked superseded, since the write path sees current rows only (E7). Then transfer pairing (`runPairingIn`, [pairing](../../../../../../docs/pairing.md)), in the same transaction, so new rows and their pairs land together (D3 here; D1–D8 in `../labels/pairing.test.ts`). Rows and the new cursor are written together as the user, so running it twice changes nothing (E1). Before the rows, Tab's starting categories (once per user, `../labels/defaults.ts`, L3). Each sync keeps how far Plaid's first pull has got (`history_status` from Plaid's `transactions_update_status`, `historyOf`: NOT_READY is a normal "pulling", never an error) and the Plaid error code a failed sync stopped on (`sync_error`, cleared by the next good one).
- `pending-match.ts` — the fixed rule when the bank doesn't name the pending row: same account, same merchant, posted 0–5 days later, amount from the pending amount up to +35%, and a match unique both ways. Anything else is yours to pick (E4).
- `carry.ts` — `carryLabels`: moves labels through the one write path (`changeIn`, a `carryOver` change, as `sync`), in the sync's own transaction, so it's checked, in history and undoable. A refusal moves nothing.
- `questions.ts` — what's left for you, computed from the rows: `pendingToPick` (which posted rows two or more dropped pending rows could have become; `readTab` shows them as `pendingPicks`) and `pickPending` (your pick, E4: refused unless it's one of the offered rows, then a `carryOver` as `user`, through the `pickPending` server action), `flaggedLinks` (links touching a dropped row, E6).
- `items.ts` — `connect` (F2), `linkToken`, `reconnected` (E9), `disconnect` (revoke at Plaid, then keep or delete the history, F4), `syncAll` (the daily safety sync).
- `webhook.ts` — `webhookAction`: SYNC_UPDATES_AVAILABLE starts a sync (Plaid's older INITIAL_UPDATE, HISTORICAL_UPDATE and DEFAULT_UPDATE come alongside it, so they don't, or each update would sync twice); `isFromPlaid`: the `Plaid-Verification` JWT (ES256, Plaid's key by key id, under 5 minutes old, the body's SHA-256), else nothing happens (F3).
- `kind.ts` — `accountKind`, the one place an account's kind is worked out: Venmo by its login's Plaid institution (`VENMO_INSTITUTION`, `ins_132083`; Plaid sends Venmo as depository / checking), a card by its type, else checking. The ledger's loader (`../labels/load.ts`), Accounts and the sync all use it (D10).
- `accounts.ts` — the Accounts screen's list, read as you; never the token.
- `log.ts` — the only log line: an event, Tab's ids and counts, Plaid's error codes (I2, I3).

The made-up December lives in Plaid's sandbox too: `pnpm --filter @tab/web plaid:december` loads it as a custom sandbox login and records the replies to `recorded/december.json`, which `recorded.test.ts` replays with no network. `live-sandbox.test.ts` runs the real thing when sandbox keys are in `apps/web/.env.local` (never in CI).

The daily sync's route answers Vercel Cron's GET (and POST) behind exactly `Bearer <CRON_SECRET>` (K2). Going live: [deploy.md](../../../../../../docs/deploy.md).

Tests: D10 (`venmo-kind.test.ts`: Venmo as Plaid sends it pairs, and rows already there pair at the next sync), L1–L6, D9, G10 and G14 on a month shaped like real Chase data (`first-real-data.test.ts`, and L1 L2 end to end in `e2e/live.spec.ts`), K2 (`app/api/plaid/daily-sync/route.test.ts`), K3 (`api.test.ts`, `e2e/accounts.spec.ts`), E1–E10, F2–F5 and I3 (`sync.test.ts`, `map.test.ts`, `pending-match.test.ts`), F3 (`webhook.test.ts`, and the route sweep), F1 (`live-sandbox.test.ts`), the December (`recorded.test.ts`), I2 (`e2e/accounts.spec.ts` and the log checks in `sync.test.ts`).
