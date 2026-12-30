# Tab

## What Tab is

A personal web app (works on a phone too) that pulls Ben's bank, card and Venmo transactions through Plaid, lets him label each one's type and category, split charges with friends, link money that came in to what friends owe, and shows what things really cost him. Built for Ben first; every row belongs to a user so others can be added later without a rebuild.

How the parts connect: [`docs/architecture.md`](docs/architecture.md). How it works, flow by flow: [`docs/how_it_works.md`](docs/how_it_works.md). Every test case: [`docs/test_cases.md`](docs/test_cases.md). Why things are the way they are: [`docs/decisions/`](docs/decisions/). The brief every builder agent reads: [`docs/agents/brief.md`](docs/agents/brief.md). If they disagree with this file, this file wins; fix the other.

## The five rules (never break these)

1. **Bank and Venmo rows are stored exactly as they came in** (raw provider JSON kept). Never edited.
2. **Labels sit on top** (type, category, shares, links). **One write path** changes them, and it writes history every time (who: user / rule / sync, when, before, after). Undo uses history.
3. **Money is integer cents**, one sign convention (**money out is negative**), with a currency column. No floats anywhere.
4. **Shares always sum exactly to the row. Links from one payment never exceed it.** Balances and totals are computed, never stored.
5. **The same money in two places counts once** (transfer pairing by exact rules; ties go to the user, never guessed).

The money math lives in `packages/ledger`: pure functions, no I/O, no clock, no randomness (lint enforces it).

## Vocabulary (use exactly these, in code names too)

Row (a transaction) · Share · Your spend (`yourSpend`) · Total paid (`totalPaid` = your spend + paid for others; fixed by bank rows, paybacks never change it) · Paid for others (`paidForOthers`) · Owed to you (`owedToYou`, a balance as of today, all time) · Paid back (linked, or paid in cash) · On me (`onMe`) · Link · Payback · Transfer ("between my accounts") · Pending · To review · "$X left".
Types: Spending, Income, Transfer, Payback, Refund.
**Never use:** true spend, cash out, fronted, forgive, net out. One-line meanings: the word list in `docs/how_it_works.md`; every term in the app gets an ⓘ with that line.

## Privacy (the repo is public)

- **Fake data only**, everywhere: tests, seeds, fixtures, screenshots, docs, PR text. Friends are Alex, Sam and Jordan; the month is the made-up December.
- **No Plaid tokens, account numbers or raw provider JSON** in logs, error messages, API replies or the browser. Plaid access tokens are exchanged on the server and stored encrypted.
- **Secrets only from env** (`.env.example` lists them, without values). Never commit one; gitleaks runs on every push.
- **Every API route requires sign-in and checks ownership.** Every query is scoped to the signed-in user, and row-level security backs it up in the database.

## Stack

TypeScript end to end, pnpm workspace, Node 22+. Next.js (App Router) + Tailwind + shadcn/ui. Postgres with Drizzle ORM and committed migrations; row-level security. Sign-in with passkeys through a standard library. Vitest (+ fast-check for random-case tests), Playwright for end to end. Plaid Node SDK, sandbox only during the build.

## Repo layout

```
apps/web/          the Next.js app (screens and API routes)
packages/ledger/   money math: pure functions on integer cents, no I/O, clock or randomness
packages/fixtures/ the made-up December: fake people, accounts and rows for tests and seeds
packages/db/       Postgres schema, migrations and client (Drizzle)
docs/              how_it_works.md, test_cases.md, decisions/, agents/brief.md
.claude/           /review and /audit, and the workflows they run (.claude/README.md)
.github/           CI, secret scan, Dependabot, PR template
```

Root scripts: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm check` (lint + typecheck + test). Run one package with `pnpm --filter @tab/<name> <script>`.

## How we work

- **Plan first** for anything non-trivial (Ben's `ben-dev-loop` plugin: `/plan` → approval → `/autopilot` → `/review` loop → `/explain-simple`). Explain things in plain, simple language.
- **Tests are named by case ID** from `docs/test_cases.md` (`C3 one payment covers several purchases`). A PR lists the cases it owns.
- **Git:** feature branch → draft PR → CI → merge. Never push to main. Stack dependent work (Graphite if `gt` is installed and signed in: `gt c -m "msg"`, `gt s`; otherwise plain branches, each PR based on the one below). No squash merges (`--merge`, keep history). Small commits with prefixes `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`.
- **PR descriptions** follow `.github/pull_request_template.md`: plain English, what was built, one example start to finish, a Test Plan with evidence. Screen changes show before and after at phone and laptop width, fake data only.
- **Pushes are expensive:** each push restarts CI. Push working code early, once, then batch review fixes and push each batch once. Run only the tests your change touches locally; CI runs the rest.
- **Draft CI vs full CI.** A push to a draft PR runs `draft checks`: lint, typecheck and tests for the packages it changed (and everything that depends on them). That is never a full run. When the review loop is clean, add the **`full-ci`** label: `full suite` runs everything plus the build, and again on each later push. Mark the PR ready only once the full suite is green (a ready PR always runs the full suite).
- **Review loop** (`/review`, `.claude/workflows/review-loop.js`) on every PR, against the PR below it. Each round: a cold reviewer, then skeptics per finding, **2 for anything touching money math, privacy, who-sees-what, secrets or CI security; 1 for UI or wording**. A finding is confirmed only if it survives. Fix every confirmed finding, any tier, with a test that fails if the fix is undone. Repeat until a round finds nothing on the final commit; past 4 rounds, keep going, but simplify the design rather than patching patches. Never ship an unreviewed last fix. "Not sure" is a to-do: dig until it's confirmed or refuted.
- **Each PR's review covers only its own changes.** A problem in code a lower PR added is fixed in that PR.
- **Who merges:** the orchestrator (the main session), in stack order, once the review loop is clean and the full suite is green. **No merge while a confirmed finding is open.** Builder agents report and exit; they don't merge.
- **Decisions** go in `docs/decisions/` (one short note: Decision / Why / Worked example, who and when) and in PR descriptions. Not in Linear.
- Ground claims in the code: read the file before saying how it works.
- A PR that changes how the parts connect (a new part, route, job or wall) updates [`docs/architecture.md`](docs/architecture.md) in the same PR.
- After a PR merges: remove its worktree and local branch.

### UI changes

- Follow [`DESIGN.md`](DESIGN.md): Paper and Night tokens, money always with cents, 44px targets, phone (390px) first, light and dark, Tab's words.
- Components come from shadcn: the `shadcn` skill (`.claude/skills/shadcn/`) and its MCP server (`.mcp.json`); run its commands in `apps/web`.
- Motion: `emil-design-eng` to build it, `improve-animations` to check it.
- The review loop checks every UI diff against its UI checklist, Vercel's guidelines (`.claude/skills/web-design-guidelines/`) and Emil's animation review.

## Code quality

- **Root fixes, never bandages (Ben, 2026-12-30).** Find the root cause and fix it where it lives: one definition, no special case layered on top, no hardcoding, no one-off data patch where the normal path can do it. Make the fix the optimal, accurate one, say in the PR why it is, check what else the same cause breaks, and pin it with a test that fails if the fix is undone.
- Don't grow a file past ~800 lines; extract the part you're touching first.
- No premature abstractions: three similar lines beat a helper used once. Extract when the logic is repeated 3+ times or a name adds real insight.
- No backwards-compatibility shims or feature flags; change the code directly and migrate the data with it.
