# Tab

Tab is a personal money app that works on a laptop and a phone. It pulls in your bank, card and Venmo transactions (through Plaid, read-only), lets you label each one, split charges with friends, and link the money they send back to what they owe. Then it shows two honest numbers: **your spend** (what things really cost you) and **total paid** (everything that left your accounts), plus who owes you what today.

- How it works, in plain English: [docs/how_it_works.md](docs/how_it_works.md)
- Every test case: [docs/test_cases.md](docs/test_cases.md)
- Decisions and why: [docs/decisions/](docs/decisions/)
- Rules for anyone (or any agent) changing the code: [CLAUDE.md](CLAUDE.md)
- Putting it online (Vercel, Neon, Plaid production): [docs/deploy.md](docs/deploy.md)

This repo is public. Everything in it uses fake data.

## Status

Phase 1 is built, in the Paper look: sign-in with a passkey; Accounts, connecting banks, cards and Venmo through Plaid (OAuth banks like Chase included), with a sync on every Plaid ping and once a day; Activity with To review (swipe to review); a row's screen; Split, Link and a share as sheets over the screen; People with Request on Venmo; Home; and Categories. Every label change goes through one write path with history and undo, transfers between your accounts are paired so the same money counts once, and the database walls off each user's rows itself. It deploys to Vercel with a Neon Postgres ([docs/deploy.md](docs/deploy.md)). The money math is in `packages/ledger` and the made-up December in `packages/fixtures`; `pnpm --filter @tab/web demo` serves the app on it ([docs/demo.md](docs/demo.md)), and `/design` shows every building block.

## Run it

You need Node 22 or newer and pnpm 10 (`corepack enable` gives you the pinned pnpm).

```bash
pnpm install
cp .env.example apps/web/.env.local   # fill in values when a feature needs them
pnpm dev                              # http://localhost:3000
```

Sign-in needs a database and these in `apps/web/.env.local`: `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL=http://localhost:3000`, and an invite code of your choosing (16+ characters) in `SIGNUP_CODE`. Then:

```bash
DATABASE_URL=... pnpm --filter @tab/db db:migrate   # create the tables
DATABASE_URL=... pnpm --filter @tab/db db:seed      # optional: two fake users with people and categories
```

Open http://localhost:3000, choose "Create account", enter the invite code, and make a passkey.

## Run the tests

```bash
pnpm test        # all unit tests
pnpm check       # lint + typecheck + tests (CI's draft checks run these for the packages a PR changed)
pnpm build       # production build of the app
pnpm --filter @tab/ledger test   # one package only
```

Screens, clicked end to end at phone and laptop size (Playwright; it starts the app itself, or reuses one already on port 3100):

```bash
pnpm --filter @tab/web exec playwright install chromium   # once
pnpm --filter @tab/web test:e2e
UPDATE_DESIGN_SHOTS=1 pnpm --filter @tab/web test:e2e     # also refresh the screenshots in docs/design/
```

They all run on one fixed "today", Thu, Dec 31, 2026 at 9pm in New York, whatever day it really is ([why](docs/decisions/2027-01-01_screen_tests_fixed_today.md)). A server you start yourself for them to reuse needs `TAB_E2E=1 TAB_E2E_NOW=2027-01-01T02:00:00.000Z` in its environment.

Tests that need a database run when `DATABASE_URL` points at a Postgres; without it they're skipped. A throwaway one:

```bash
docker run -d --name tab-pg -e POSTGRES_USER=tab -e POSTGRES_PASSWORD=tab -e POSTGRES_DB=tab_test -p 5432:5432 postgres:16-alpine
DATABASE_URL=postgres://tab:tab@localhost:5432/tab_test pnpm test
```

## What's where

| Folder | What it holds |
| --- | --- |
| `apps/web` | The app: Next.js, Tailwind, shadcn/ui |
| `packages/ledger` | Money math. Plain functions on whole cents, no clock, no network, no randomness |
| `packages/fixtures` | The made-up December: fake people (Alex, Sam, Jordan), accounts and rows that tests and seeds use |
| `packages/db` | The Postgres schema, migrations, row-level security and client (Drizzle) |
| `docs` | How it works, test cases, decisions |

## CI

Every push to a draft pull request checks only the packages it changed. The full suite (everything plus the build and the end-to-end screen tests) runs on `main`, on pull requests marked ready, and on drafts with the `full-ci` label. A secret scan (gitleaks) runs on every push.
