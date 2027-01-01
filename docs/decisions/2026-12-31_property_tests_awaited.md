# Property tests are awaited, and lint keeps every promise handled (2026-12-31)

**Decided by:** the orchestrator, Dec 31, 2026 (the periods builder found that fast-check 5's `fc.assert` returns a promise nobody awaited); built by the await-properties PR's builder.

## Decision

Every `fc.assert` is awaited inside an `async` test. fast-check 5 has no synchronous form (`assert`, `check`, `sample` and `statistics` all return promises, even for a synchronous property), so awaiting is the only way. Lint enforces it everywhere, source and tests, with type-aware `@typescript-eslint/no-floating-promises`, `no-misused-promises` and `await-thenable` (`floatingPromises` in the root `eslint.config.mjs`, used by the packages and the web app). Every file is read through its nearest `tsconfig.json` (the ledger's tests have theirs in `packages/ledger/test/`, since they may use node and the ledger may not), so each file lints one way, the way a lint test sees it too. The ledger's tests get a 60-second test timeout (its `test` script), since a test now waits for the thousands of cases it runs.

## Why

The root cause is a promise left floating, not fast-check: any un-awaited promise in a test (or a server route) can fail without failing anything. So the fix is the lint rule, which catches every such promise, not a wrapper around `fc.assert`. Vitest already fails a run on an unhandled rejection, but it blames whichever test is running at the time, and a slow property can still be running when its file ends; awaited, a failure fails its own test with its counterexample.

## Worked example

`A5 10,000 random splits…` used to return at once and pass in a few milliseconds while its cases ran in the background. Awaited, it runs all 10,000 ledgers (about 25 seconds) before it passes, and if a split with Alex, Sam and Jordan ever added up to a cent more than the row, the test itself would fail, showing that split. Writing `fc.assert(...)` without `await` is now a lint error.
