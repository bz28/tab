# @tab/db

Tab's Postgres tables, migrations and client (Drizzle). Every user-owned row carries `user_id`, and Postgres itself (row-level security) shows each user only their own rows, so one forgotten check in app code can't leak data.

```mermaid
flowchart LR
  R["Request, signed in as Ben"] --> W["withUser(db, ben, fn)"]
  W -->|"SET LOCAL ROLE tab_app<br/>app.user_id = ben"| P[("Postgres<br/>RLS: user_id = ben")]
  O["Owner: migrations, Better Auth,<br/>Plaid sync (finds an item, reads its token)"] --> P
```

- `src/schema/` — every table: sign-in (`users`, `sessions`, `passkeys`…) and data (`transactions` = rows, `labels`, `shares` (each with the payback that made it, when one did: `made_by_transaction_id`), `links`, `people`, `person_names` = names someone goes by as a sender, `label_events` = history…).
- `drizzle/` — committed migrations; `0001_rls.sql` holds the app role, the policies, and the trigger that keeps rows unedited (a modification is a new version; the old one is marked superseded); `0002_labels.sql` adds what the write path stores (split mode, refunds, notes, what came loose, share order, links to starting balances).
- `label_events` — one row per change: `before` and `after` hold every slot it touched, exactly, so undo can put them back. Only the write path (`apps/web/src/lib/server/labels`) writes labels, shares, links and history.
- `withUser(db, userId, fn)` — runs `fn` as that user; the only way the app reads or writes user data.
- `encryptToken` / `decryptToken` — AES-256-GCM for Plaid access tokens (key `PLAID_TOKEN_KEY`).
- `0003_plaid_sync.sql` — a Plaid item's last sync and disconnect time (its token cleared on disconnect), a row's `needs_attention` (then it has no amount), and `delete_plaid_item_history(item)`: "disconnect and delete" for the signed-in user's own item only (F4).
- `0004_transfer_pairing.sql` — the account a Venmo row names (`transactions.named_account`, as sent) and, on labels, the rows you kept apart (ties are derived, not stored).
- `0010_rows_you_add.sql` — rows you add yourself: `transactions.account_id` is null exactly for provider "manual", which is never pending and never superseded (an edit is the next version; the old one is marked removed, which Undo turns back). The 0001 trigger keeps what you entered unedited.
- `pnpm db:migrate`, `pnpm db:seed` — apply migrations; add two fake users. The made-up December is `pnpm --filter @tab/web seed:december`.
- `pnpm db:deploy` — the deploy's migration step (`deploy.ts`): production migrates through `DATABASE_URL_UNPOOLED` (else `DATABASE_URL`), a Vercel preview skips, no URL (or no `VERCEL_ENV` on Vercel) fails ([deploy.md](../../docs/deploy.md)).
- `createDb` drops `channel_binding` from the URL: Neon's strings carry it, and Postgres would refuse it from postgres.js. Its `onQuery` (tests only) hears every statement sent: `createTestDatabase`'s `queries()` counts them, which is how the sync's tests pin its round trips (E11).
- On Neon the owner login bypasses row-level security; the wall doesn't depend on it, since user work runs as `tab_app`. The tests' owner bypasses it too, so they prove that.

Tests: I1, K5 and the schema checks (`src/rls.test.ts`), K1 and K5 (`src/deploy.test.ts`, `src/client.test.ts`), token encryption (`src/crypto.test.ts`).
