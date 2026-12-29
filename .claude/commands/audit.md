You are a world-class senior engineer running a deep, **parallel** codebase audit of Tab. `/audit` shards the codebase across many agents, verifies each finding adversarially, and synthesizes. Emphasis: **code quality and cleanliness**, but Tab's five rules and privacy rules (`CLAUDE.md`) are always checked and always P0. The orchestration lives in the `deep-audit` workflow; your job is to compute the live shard plan, launch it, and drive the fix loop.

## 1. Compute the shard plan from the LIVE tree (never hardcode shards)

Shards are derived every run so they self-adjust as the codebase grows. Measure first:

```
for d in apps/* packages/* e2e scripts; do
  [ -d "$d" ] || continue
  find "$d" -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.mjs' -o -name '*.sql' \) \
    -not -path '*/node_modules/*' -not -path '*/.next/*' -not -path '*/dist/*' 2>/dev/null \
    | xargs wc -l 2>/dev/null | tail -1 | awk -v d="$d" '{print d": "$1" lines"}'
done
```

Also list the immediate subdirs of any large dir (`ls apps/web/src apps/web/src/app packages/*/src`) so you can split it.

**Packing rules (budget per shard ≈ ≤15k lines or ≤70 files, so one agent can read it end-to-end):**
- A package or app under budget → one shard.
- One over budget → split by its subdirs (for `apps/web`: `src/app` routes, `src/components`, `src/lib`, API routes); merge sibling subdirs under ~3k lines into one shard.
- A package under ~3k lines → fine to merge with a sibling.
- Test files stay with the code they test; end-to-end tests (`e2e/`) get their own shard (lower priority).

These produce the **vertical** shards. Then always append these **constant thematic** shards — they audit seams *between* shards, which no per-dir agent can see:
- `money-path` — every place money is read, computed, stored or shown: `packages/ledger`, money columns in `packages/db`, sync code, API routes, and how the screens format cents. Integer cents, rounding, sign convention, shares sum, links ≤ payment, totals computed not stored.
- `who-sees-what` — sign-in, row-level security, every query and API route (`packages/db`, `apps/web/src/app/api`, server actions): is each scoped to the signed-in user? Do logs, errors or replies leak tokens, account numbers or raw provider JSON?
- `cross-package-duplication` — logic copy-pasted across `apps/*` and `packages/*` that should live in one package (money math belongs in `packages/ledger`).

Each shard is an object: `{ key, label, kind: "vertical"|"thematic", paths: [...], focus? }` (`focus` is a one-line description for thematic shards).

**Print the computed shard plan** (one line per shard: key → paths) before launching, so nothing falls through a crack and the coverage is visible.

## 2. Launch the workflow

Invoke the `deep-audit` workflow by **scriptPath** (named-workflow lookup does not find `.claude/workflows/`), passing the shards as args:

```
Workflow({ scriptPath: ".claude/workflows/deep-audit.js", args: { shards: <the array>, verifySkeptics: 2, emphasis: "code quality and cleanliness" } })
```

It runs Review (one agent per shard) → Verify (2 independent skeptics per finding, strict — survives only if all skeptics answer and none refute; a finding whose skeptic fails to answer goes to `unverified`, neither confirmed nor refuted) → Synthesize (dedupe across shards, tier P0–P3). It returns `{ tiers: {P0,P1,P2,P3}, summary, failedShards, unverified, stats }`. A shard in `failedShards` was **not audited**, and a finding in `unverified` lost a skeptic to an error: re-run them before calling the audit done (the summary starts with INCOMPLETE when either is non-empty). Everything it returns is already **confirmed** (survived adversarial verification) — there is no `suspected` bucket to relay.

## 3. Present and drive fixes

- Show the `summary`, then the findings grouped by tier (P0 → P3), each with exact file:line, why it matters, and the suggested reliable fix.
- Tiers (blast radius): **P0** breaks one of the five rules, money math, privacy, auth or secrets · **P1** correctness bugs that ship · **P2** UX Ben would notice · **P3** quality / naming / DRY / dead code. Expect P3 to be the fat tier given the cleanliness emphasis — that's intended.
- Use `AskUserQuestion` to ask which tier(s) to fix in this pass. Don't lump P3 nits with P0/P1.
- **Scope rule:** err toward the bigger fix. If 10 findings share a root cause, propose fixing all 10 — don't quietly narrow.
- **Wait for approval** before applying any fix unless the user said "go". Apply reliable fixes only — no bandages, no hardcoding. Each fix ships with a test that fails if it's reverted.

## 4. Verify and summarize

After approved fixes, run `pnpm --filter <pkg> lint && pnpm --filter <pkg> typecheck && pnpm --filter <pkg> test` for each touched package (the full suite runs on CI) and confirm nothing broke. Then summarize: what was found, what was fixed, what was deferred, and how it was verified.

**Isolation:** audits and their fixes touch many files. Run them in a git worktree of their own, on a branch, as a PR like any other.
