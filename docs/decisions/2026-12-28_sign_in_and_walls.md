# Sign-in and the walls between users (2026-12-28)

**Decided by:** PR 2's builder agent, 2026-12-28 (within the approved plan: passkeys, row-level security)

## Decision

- **Better Auth** with its passkey plugin, not Auth.js. Passkeys are the only way in: no passwords, no email links.
- **Sign-up is one step and closed by default.** You type your name and email and make a passkey; the account is created only once the passkey checks out. Only emails in `SIGNUP_EMAILS` can sign up.
- **The database enforces who sees what.** The app never queries as the table owner: each request switches to a limited role (`tab_app`) and sets the signed-in user for that transaction only. Postgres row-level security then shows and accepts only that user's rows.
- **Plaid access tokens** are encrypted (AES-256-GCM, key `PLAID_TOKEN_KEY`), and the app's role can't even select the column. Only the sync job (PR 5), as the owner, reads one.
- **Rows are never edited:** a database trigger refuses any change to a stored row except marking it removed, and the app's role can't delete rows. History (`label_events`) is append-only.

## Why

- Auth.js marks its passkey provider experimental and wants an email provider first. Better Auth's plugin supports making the passkey and the account together, has a Drizzle adapter, and keeps sessions in our Postgres.
- The repo is public and Tab is personal: an open sign-up would let anyone use Ben's Plaid quota.
- Checks in app code are easy to forget in one new query. A policy in the database can't be forgotten, and the I1 test proves it table by table.
- Foreign keys and unique keys skip row-level security, so every link between tables carries `user_id` (a share can't point at someone else's row) and every unique key starts with `user_id` (one user's row can't collide with, and so reveal, another's).

## Worked example

Ben signs up as `demo@example.com` with Face ID. A second fake user, Blake, signs in on another phone. Blake's Activity query runs as `tab_app` with `app.user_id` = Blake: Postgres returns none of Ben's rows, and if Blake's request tried to attach a share to Ben's Ticketmaster row, the database would refuse it.
