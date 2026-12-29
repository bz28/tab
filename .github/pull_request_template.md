<!-- Write so anyone can follow it, including someone who has never coded.
     Define every technical word. Short sentences. Fake data only (the repo is public).
     Delete these comments. -->

## What this PR does

<!-- 2–3 sentences: the problem, and what this PR adds to solve it. -->

## Words used below

<!-- Every term a non-coder might not know, one plain sentence each, with an example.
     Tab's own words (Row, Share, Your spend…) mean what docs/how_it_works.md says. -->
- **Term:** meaning. Example: …

## What we built

<!-- Numbered, everyday language. One item per meaningful piece, not per file. -->
1. **Name:** what it is and why we need it.

## One example, start to finish

<!-- A real case walked through step by step, with fake numbers (Alex, Sam, Jordan; the made-up December). -->

## Test cases this PR owns

<!-- The IDs from docs/test_cases.md, each with the test that proves it (tests are named by ID). -->

## How we know it works

<!-- Tests run and their results, reviews, anything checked by hand. -->

## Decisions

<!-- Any decision made in this PR: who, when, what, why. Big ones also get a note in docs/decisions/. -->

## Not in this PR

<!-- What people might expect here but is coming later. -->

## Review rounds

<!-- One line per /review round: what was found, what was fixed, and the pin for each fix. -->

## Before and after

<!-- Only for a change you can see: screenshots at phone and laptop width, fake data only. -->

## Test Plan

- [ ] `pnpm --filter <pkg> lint && pnpm --filter <pkg> typecheck && pnpm --filter <pkg> test` for each touched package locally (the full suite runs on GitHub CI)
- [ ] `pnpm build` (if apps/web changed)
- [ ] Draft checks green
- [ ] Review rounds until one comes back clean
- [ ] `full-ci` label added; full suite green before marking ready
- [ ] Secret scan green; no real data, tokens or account numbers anywhere in the diff
