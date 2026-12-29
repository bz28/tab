# Sign-in and the walls between users (2026-12-28)

**Decided by:** PR 2's builder agent, 2026-12-28 (within the approved plan: passkeys, row-level security)

## Decision

- **Better Auth** with its passkey plugin, not Auth.js. Passkeys are the only way in: no passwords, no email links.
- **Sign-up needs an invite code.** You type your name, email and the invite code (`SIGNUP_CODE`, at least 16 characters; unset means closed) and make a passkey. The code is checked in a POST body and never stored or put in a URL (where request logs would keep it); what's kept is a 10-minute, single-use ticket in a signed cookie. The account is created only once the passkey checks out.
- **The database enforces who sees what.** Everything done for a user runs as a limited role (`tab_app`) with the signed-in user set for that transaction only. Postgres row-level security then shows and accepts only that user's rows. The table owner isn't limited (it runs migrations, Better Auth, and the sync job's cross-user work), so the web app uses the owner connection only inside Better Auth. Tests run as a non-superuser owner, as in production, because a superuser would skip the policies.
- **Plaid access tokens** are encrypted (AES-256-GCM, key `PLAID_TOKEN_KEY`), and the app's role can't even select the column. Only the sync job (PR 5), as the owner, reads one.
- **Rows are never edited:** a database trigger refuses any change to a stored row except marking it removed, even by the owner, and the app's role can't delete rows. History (`label_events`) is append-only.

## Why

- Auth.js marks its passkey provider experimental and wants an email provider first. Better Auth's plugin supports making the passkey and the account together, has a Drizzle adapter, and keeps sessions in our Postgres.
- The repo is public and Tab is personal: an open sign-up would let anyone use Ben's Plaid quota. An email allowlist isn't enough, because Tab sends no mail and so can't check that you own the address: anyone who knew an allowed email could claim it first. A secret code can't be guessed from public information.
- Checks in app code are easy to forget in one new query. A policy in the database can't be forgotten, and the I1 test proves it table by table.
- Foreign keys and unique keys skip row-level security, so every link between tables carries `user_id` (a share can't point at someone else's row) and every unique key besides the random primary key starts with it (one user's provider ids can't collide with, and so reveal, another's). Write paths never take a row id from the browser.

## Worked example

Ben signs up as `demo@example.com` with Face ID and the invite code. A second fake user, Blake, signs in on another phone. Blake's Activity query runs as `tab_app` with `app.user_id` = Blake: Postgres returns none of Ben's rows, and if Blake's request tried to attach a share to Ben's Ticketmaster row, the database would refuse it.
