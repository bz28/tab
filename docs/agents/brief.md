# Tab, Phase 1: shared brief for every builder

> This is the shared brief every builder agent reads before starting. `CLAUDE.md` is the rulebook: if this brief and `CLAUDE.md` ever disagree, `CLAUDE.md` wins.

Read this first. Your own brief says only your PR's scope.

## What Tab is
A personal web app (works on phone too) that pulls Ben's bank, card and Venmo transactions through Plaid, lets him label type and category, split charges with friends, link money that came in to what friends owe, and shows his real spend. Built for Ben first; every row belongs to a user so others can be added later.

The approved plan lives in the repo: `docs/how_it_works.md` (vocabulary, the product in five ideas, formulas and every flow; the five rules below are the engineering rules), `docs/test_cases.md` (every test case, by ID) and `docs/decisions/` (one note per decision). Together they are the source of truth for scope, vocabulary, flows and test cases. Fuller screen mockups exist outside the repo (`phase1_screens_old_terms.md`) but use OLD terms; the terms in `docs/how_it_works.md` win.

## Vocabulary (use exactly these, in code names too)
Row (a transaction), Share, Your spend (`yourSpend`), Total paid (`totalPaid` = your spend + paid for others; fixed by bank rows, paybacks never change it), Paid for others (`paidForOthers`), Owed to you (`owedToYou`, a balance as of today, all time), Paid back (linked or paid in cash), On me (`onMe`, replaces "forgive"), Link, Payback, Transfer ("between my accounts"), Pending, To review, "$X left". Types: Spending, Income, Transfer, Payback, Refund. Never use: true spend, cash out, fronted, forgive, net out.

## The five rules (never break)
1. Bank and Venmo rows are stored exactly as they came in (raw provider JSON kept). Never edited.
2. Labels (type, category, shares, links) sit on top. ONE write path changes them, and it writes history (who: user/rule/sync, when, before, after) every time. Undo uses history.
3. Money is integer cents, one sign convention (money out negative), currency column. No floats anywhere.
4. Shares always sum exactly to the row. Links from one payment never exceed it. Balances and totals are computed, never stored.
5. The same money in two places counts once (transfer pairing by exact rules; ties go to the user, never guessed).

## Stack
TypeScript end to end, pnpm. Next.js (App Router) + Tailwind + shadcn/ui. Postgres with Drizzle ORM and migrations; row-level security so a user can only read their rows. Auth: passkeys via a standard library (Better Auth or Auth.js). Vitest (+ fast-check for random-case tests), Playwright for end-to-end. Plaid Node SDK, sandbox only during build. The money math lives in a pure package with no I/O, no Date.now, no Math.random.

## Privacy (the repo is public)
Fake data only, everywhere: tests, seeds, screenshots, docs. No account numbers or Plaid tokens in logs, API replies, or the browser. Secrets only from env; never commit them (gitleaks runs in CI). Every API route requires sign-in and checks ownership.

## Design bar
Calm, clear, beautiful. One accent color, generous spacing, tabular numbers for money, every term has an ⓘ hover/tap with its one-line meaning (from the word list in `docs/how_it_works.md`). Design for phone first, then laptop. Use Ben's /ui skill for any screen work. Screens PRs include before/after screenshots at phone and laptop width (fake data only).

## How you work
- One PR, your own git worktree and branch. Use Graphite if `gt` is installed and signed in (otherwise plain git branches stacked on the PR below, opened with `gh pr create --draft --base <branch below>`): `gt c -m "feat: ..."` per small commit (prefixes feat/fix/docs/chore/refactor/test), `gt s` to submit. Never push to main. No squash merges.
- Open the PR as a DRAFT. Push working code early, once; batch review fixes and push each batch once (each push restarts CI).
- Tests: write the tests for the test cases your PR owns (named by case ID, e.g. `C3 one payment covers several purchases`). Run only the tests your change touches locally; CI runs the rest.
- Review loop: run `.claude/workflows/review-loop.js` (or /review) on your PR against the PR below it. Each round: a cold reviewer plus skeptics per finding (2 for anything touching money math, privacy or who-sees-what; 1 for UI or wording). Fix every confirmed finding with a test that fails if the fix is undone. Repeat until a round finds nothing (max 4).
- When the loop is clean, add the `full-ci` label. When the full run is green, mark the PR ready and report. The orchestrator merges; you don't.
- PR description follows `.github/pull_request_template.md`: plain English, what was built, one example start to finish, Test Plan with evidence.
- Ask the orchestrator (your parent session) only for a genuine question of intent; otherwise decide, note it in the PR, and keep going.
- Report back to the orchestrator: PR link, head SHA, review rounds and results, CI state, anything left open. Then exit.
- Keep scratch files in /tmp/<your-session-name>/.
