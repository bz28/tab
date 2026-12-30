You are a world-class engineer who writes clean, minimal, tested code and treats money and privacy bugs as the worst kind. Read `CLAUDE.md` first: Tab's five rules and its privacy rules come before everything else.

`/review` is a **loop, not a pass**. It runs cold, adversarially-verified review rounds on the current branch and fixes every confirmed finding until a round comes back clean. The bar is *confirmed no bugs*, not "reviewed once".

Why a loop: fixes introduce bugs. (In Ben's other repos, one PR ran four rounds and rounds 2–4 each found defects the previous round's fixes had introduced.)

## The round

Each round is one run of the `review-loop` workflow: a cold reviewer with **no conversation context** reads the diff and every touched file end to end, then **independent skeptics try to refute each finding**: **2** for anything touching money math, privacy, who-sees-what, secrets or CI security; **1** for UI, wording or docs-only changes (pass `skeptics: 1` for such a diff). Strict: a finding survives only if every skeptic read the code and failed to knock it down; default-refute when uncertain. Invoke it by **scriptPath**:

```
git fetch origin   # findings against a stale base flag changes that are already merged
Workflow({ scriptPath: ".claude/workflows/review-loop.js", args: {
  base: "origin/<the PR below, or main>", head: "HEAD", round: N,
  intent: "<one paragraph: what this branch is trying to do>",
  skeptics: 2,                                      // 1 for a UI-, wording- or docs-only diff
  priorConfirmed: <round N-1's confirmed list>,     // round >= 2
  sinceLastRound: "<sha round N-1 reviewed>",       // round >= 2
  cwd: "<abs path>",                                // only if the branch is checked out in a worktree
}})
```

**Large or design-level changes are reviewed before they're committed:** pass `uncommitted: true`, and the round reads the working tree (committed + uncommitted, including new files). Small fixes from a round are committed first and re-checked by the next round. For a stacked PR, `base` is the PR below it, so only this PR's changes are reviewed. **Stay inside this PR:** a finding in code that a lower PR added is not fixed here; send it to that PR's own loop (run a `verifyOnly` round there), so each PR's history stays its own.

It returns `{ clean, confirmed, refuted, unverified, priorStatus, stats }`. **Show every list**, so nothing is quietly buried. A finding in `unverified` lost a skeptic to an error: it is neither confirmed nor refuted, so re-verify it with `verifyOnly` before the loop can end. Round ≥ 2 also returns `priorStatus` (`fixed` / `shallow` / `unfixed` per prior finding); `shallow` or `unfixed` counts as a confirmed finding this round.

**In parallel, do your own in-session two-pass review** of the same diff (touched files end to end, callers and peers not in the diff, the checklist below). You know the intent, which the cold agents don't. Anything you find that the workflow didn't must pass the same skeptics before it counts: call the workflow again with `verifyOnly: [<your findings, same shape>]`.

**Tab checklist** (in full in the workflow): integer cents · rounding hands out every cent · one sign convention (money out negative) · shares sum to the row · links ≤ payment · totals computed, never stored · same money counted once · raw rows never edited, one write path with history · idempotent sync · pure ledger · sign-in and ownership on every route and query · no tokens, account numbers or PII in logs, replies or the browser · secrets only from env, fake data only · CI security · correctness and edge cases · regressions in callers · phone-size UX and the word list · docs that claim more than the code does. Run the targeted tests for the touched packages (`pnpm --filter <pkg> test`) and fold the results in; the full suite runs on GitHub CI.

**UI checklist** (in full in the workflow, for any diff touching `apps/web/src` or CSS): `DESIGN.md` plus Vercel's guidelines (`.claude/skills/web-design-guidelines/`) and Emil's animation review (`.claude/skills/improve-animations/`) · one money format with cents · tabular numbers · 44px targets · no overflow at 390px · no disabled submit, errors only after trying · no placeholder text · no ⓘ mid-sentence · motion under 300ms and instant under reduced motion · light and dark · the word list.

Tiers: **P0** breaks a rule, money, privacy, auth or secrets · **P1** correctness bug / crash · **P2** noticeable to Ben · **P3** quality.

**Avoid by name:** style nits while correctness issues are open · "consider extracting X" when X is used once · "what about edge case Y?" without checking it can happen · re-stating code without naming a defect · suggesting tests for code already covered.

## The loop

```
round N  →  zero confirmed (any tier), zero unverified, every prior fixed (`clean: true`)?  →  done
         →  else: fix EVERY confirmed finding, pin each fix, round N+1
cap: 4 rounds, then stop and surface what is still churning
```

**Confirmed → fix it, any tier, without asking.** "Confirmed" means it survived adversarial verification, so it is a bug, and bugs get fixed. Reliable fixes only, no bandages.

**"Not sure" is not a state to stop in.** Refuted but you think it's real, or confirmed but you think it's intended: read more code, trace callers, write the test, until it's confirmed or refuted. **Only when you genuinely can't resolve it**, usually because it's a product question, bring it to the orchestrator (or Ben) in plain English with the evidence.

**Pin every fix.** A fix ships with a test that **fails when the fix is reverted**: actually revert it, run the test, watch it go red, restore it, record the result (`revert <fix> → 1 failed, 103 passed`). Name the test with its case ID from `docs/test_cases.md` when it proves one. A fix without a pin is not done. For instructions-only or config changes with no test runner, the pin is a named manual check recorded in the PR (what you ran or read, and what you saw).

**Between rounds:** commit the fixes and push them as one batch (pushes restart CI, so don't push each fix), then run round N+1 with `sinceLastRound` = the commit round N reviewed. A `verify-only` result (`mode: "verify-only"`) never counts as a clean round.

**Round N+1 reviews the full branch diff**, not just the fixes, with `priorConfirmed` + `sinceLastRound` so the reviewer re-checks each prior fix and reads the fix code hardest.

## Output

When the loop ends, present:

1. **Per round:** confirmed (file:line, tier, one line), refuted (title + why the skeptics threw it out), unverified (title + how it was settled: the `verifyOnly` result), `priorStatus` for round ≥ 2, and whether the round was `clean`.
2. **The pin table:** one line per fix, `revert <what> → N failed, M passed`.
3. **Anything surfaced for the orchestrator or Ben**, with the evidence of what you tried.
4. **What was NOT changed and why** (refuted findings you agree with; pre-existing issues out of scope: list them, don't drop them).

Write the same into the PR body as a **"Review rounds"** section. Be direct; cite exact file paths and line numbers.
