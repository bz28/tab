# Deploying Tab (Vercel + Neon + Plaid)

Tab runs on Vercel (Hobby plan), its Postgres is Neon (made from Vercel's Storage tab), and banks come in through Plaid: sandbox first, then production with real banks, OAuth banks like Chase included. Every setting the build needs is in [`apps/web/vercel.json`](../apps/web/vercel.json); this page is what you set by hand and how to check it worked. The why: [decision](decisions/2026-12-29_deploy.md).

```mermaid
flowchart LR
  G["push to main"] --> I["pnpm install<br/>(the whole workspace)"]
  I --> M["db:deploy: migrations<br/>(production only, DATABASE_URL_UNPOOLED)"]
  M --> B["next build"] --> V["Vercel: the app<br/>(DATABASE_URL, pooled)"]
  C["Vercel Cron, daily 11:00 UTC"] -->|"GET, Bearer CRON_SECRET"| V
  P["Plaid"] -->|"signed pings: PLAID_WEBHOOK_URL"| V
  V -->|"Link token with redirect_uri<br/>= AUTH_URL/accounts"| P
  V --> N[("Neon Postgres<br/>RLS as tab_app")]
  M --> N
```

## 1. Vercel project

- **Root Directory:** `apps/web`. Framework: Next.js. Keep "Include files outside the root directory in the Build Step" on (the default): the app builds the workspace packages in `packages/`.
- **Install, build and cron** come from `apps/web/vercel.json`; leave the dashboard's overrides off. Install is `pnpm install --frozen-lockfile` (pnpm finds the workspace root itself), build is `pnpm --filter @tab/db db:deploy --vercel && pnpm build`.
- **Node.js:** 22.x or newer (Settings → Build and Deployment).
- **Production branch:** `main`. **Only production deploys at all:** `vercel.json`'s `ignoreCommand` (`[ "$VERCEL_ENV" != "production" ]`) skips every other build, since Vercel skips a build when that command exits 0. The Neon integration puts the database variables on Preview too, so a branch preview would otherwise run unreviewed code (the repo is public) against the production database. A pull request shows Vercel's check as skipped ("Ignored Build Step"); that's expected. Only production builds migrate (section 2).
- **System environment variables:** keep "Automatically expose System Environment Variables" on (the default). The migration step reads `VERCEL_ENV` to tell production from a preview (`--vercel` tells it it is on Vercel), and refuses to run without it; the `ignoreCommand` above also skips any build without it.

## 2. Database (Neon)

Create it under **Storage → Create → Neon**, connected to the project. It injects `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` (direct) and more (`PGUSER`, `POSTGRES_URL_NON_POOLING`…); Tab reads only the first two. Use no env prefix.

- **Migrations run on deploy.** `db:deploy` runs before `next build`: on a production build it applies any migration not yet applied, through `DATABASE_URL_UNPOOLED` (migrations are one long transaction; the pooler isn't for that), and running it again changes nothing. No database URL in production fails the build, so code never ships ahead of its tables. A preview build skips it too, a second wall behind the `ignoreCommand` above (which stops previews from building at all), so a branch's unmerged migration never touches the production database.
- **Row-level security on Neon:** nothing to do by hand. Neon's owner (`neondb_owner`) is not a superuser, but it can make roles, and, unlike plain Postgres, **it bypasses row-level security**. That's fine, because Tab never relies on the owner being limited: the first migration makes the `tab_app` role (`NOLOGIN NOBYPASSRLS`, owns nothing) and lets the owner switch to it, and every request for a user runs `SET LOCAL ROLE tab_app` plus that user's id, inside its transaction ([`withUser`](../packages/db/src/client.ts)). Postgres applies the policies to `tab_app`, whatever the owner may do. Every test runs this way, as an owner with `BYPASSRLS` (K5, I1). No second login role or extra password is needed.
- **The pooled URL at runtime** is safe: the role and user id are set with `SET LOCAL` inside a transaction, which the pooler (transaction mode) keeps on one connection and clears at commit, so nothing reaches the next request.
- Neon's connection strings end in `channel_binding=require`, which the driver (postgres.js) would send to Postgres as a setting it refuses; `createDb` drops it. TLS still comes from `sslmode=require`.

## 3. Environment variables

Set these for **Production** (Settings → Environment Variables), then redeploy: a change takes effect only on the next deployment. Values below are examples, never real ones.

| Name | What it is | How to get it |
| --- | --- | --- |
| `DATABASE_URL` | Neon's pooled URL, used by the app | Injected by the Neon integration |
| `DATABASE_URL_UNPOOLED` | Neon's direct URL, used by migrations on deploy | Injected by the Neon integration |
| `AUTH_URL` | The app's address, no trailing slash: `https://tab.example.vercel.app`. Passkeys are tied to it, and OAuth banks return to `AUTH_URL/accounts` | Your production domain |
| `AUTH_SECRET` | Signs sign-in sessions | `openssl rand -base64 32` |
| `SIGNUP_CODE` | The invite code that creates an account (16+ characters). Empty closes sign-up | `openssl rand -hex 16` |
| `PLAID_CLIENT_ID` | Your Plaid client id | Plaid dashboard → Developers → Keys |
| `PLAID_SECRET` | The secret **for `PLAID_ENV`** (sandbox and production secrets differ) | Plaid dashboard → Developers → Keys |
| `PLAID_ENV` | `sandbox` or `production` | You choose |
| `PLAID_WEBHOOK_URL` | Where Plaid pings new data: `AUTH_URL` + `/api/plaid/webhook` | Typed by you |
| `PLAID_TOKEN_KEY` | Encrypts Plaid access tokens at rest: exactly 32 bytes, base64. **Never change it** once a bank is connected (the stored tokens can't be read without it) | `openssl rand -base64 32` |
| `CRON_SECRET` | Vercel Cron sends it as `Authorization: Bearer <it>` to the daily sync | `openssl rand -hex 32` |
| `AUTH_TRUSTED_ORIGINS` | Optional, empty by default. Comma-separated exact origins (`https://host`) Better Auth accepts besides `AUTH_URL`'s, needed only behind a proxy that rewrites the `Origin` header (a preview tunnel). A malformed entry makes every signed-in page and API call fail (Better Auth is built on first use) | Leave unset on Vercel |

Nothing here is ever logged or sent to the browser. `.env.example` lists the same names, without values.

## 4. The daily sync (Vercel Cron)

`vercel.json` turns on Fluid compute (so a function may run 300 seconds on Hobby, the sync's limit) and schedules `GET /api/plaid/daily-sync` daily at 11:00 UTC (6am in New York; on Hobby it runs some time in that hour). Vercel sends `Authorization: Bearer $CRON_SECRET` on its own once `CRON_SECRET` is set; the route takes exactly that and refuses everything else (K2). It's the safety net: Plaid's pings do the real-time work.

## 5. Plaid

**Now, in sandbox** (dashboard.plaid.com):

1. **Developers → API → Allowed redirect URIs:** add `AUTH_URL/accounts` (for example `https://tab.example.vercel.app/accounts`). Tab sends this `redirect_uri` with every link token whenever `AUTH_URL` is https, so until it's listed, **Connect a bank fails** with Plaid's "redirect URI not allowed". (Locally, with `http://localhost`, none is sent and OAuth banks just aren't offered.)
2. Connect "First Platypus Bank" with `user_good` / `pass_good`, and "Platypus OAuth Bank" to try the OAuth round trip.

**Going to production (Trial plan):**

1. Request production access: complete the application profile, company profile and the security questionnaire. On the Trial plan, Plaid lets a few real banks connect for free.
2. **OAuth banks (Chase and most big ones):** under the OAuth institutions page, complete what Plaid asks (usually the same profile plus a review). Each bank turns on separately and can take days; until then it isn't offered.
3. Copy the **Production** secret (Developers → Keys).
4. Keep the redirect URI from step 1 above.

**Switching sandbox → production:**

1. In Tab, disconnect every sandbox bank and choose **Delete its history** (sandbox tokens don't work in production, and fake rows would mix with real ones). Or start from a fresh Neon database.
2. Set `PLAID_ENV=production` and `PLAID_SECRET` to the production secret, then redeploy. With `PLAID_ENV=production`, a non-https `AUTH_URL` stops Plaid from starting.
3. Connect your real banks from Accounts. An OAuth bank opens its own site, then returns to `/accounts?oauth_state_id=…`, where Plaid's window picks up where it left off (K3). Finish in the same browser you started in: the window's one-time token waits there, and nowhere else.

## 6. Check it after a deploy

1. **Build log:** `db:deploy: migrations applied (through DATABASE_URL_UNPOOLED).` then `next build` succeeds.
2. **The wall**, in Neon's SQL editor: `select rolname, rolbypassrls from pg_roles where rolname in ('tab_app', 'neondb_owner');` shows `tab_app | f`. `select count(*) from drizzle.__drizzle_migrations;` equals the files in `packages/db/drizzle/*.sql`.
3. **Sign up:** open `AUTH_URL`, Create account with the invite code, make a passkey. You land on Home.
4. **A bank:** Accounts → Connect a bank. Accounts says "Pulling your … history…" and Home a quiet note; rows arrive within minutes (Plaid's ping) and the screens fill in with no reload. Then "Up to date · N rows".
5. **The cron:** Settings → Cron Jobs → Run, then check the function log for a 200; or `curl -H "Authorization: Bearer $CRON_SECRET" "$AUTH_URL/api/plaid/daily-sync"` answers `{"synced":…,"failed":0}`. Without the header: 401.
6. **Signed out:** `curl -i "$AUTH_URL/api/me"` answers 401.

## 7. Once, after the first-real-data release

Accounts that existed before Tab's starting categories get them at their next sync (a Plaid ping or the daily cron). To give them now instead (each user once; safe to run again):

```bash
DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm --filter @tab/web categories:backfill
```

Nothing else needs running: the migration (`0005`) drops the stored "before Tab" flag; the start date and ties are worked out on every read; and the next sync (a ping or the daily cron) takes apart any card-payment pair the older, looser rule made, with history.
