# Why the daily sync timed out, and the fix (2026-12-30)

**Decided by:** the sync-speed builder agent, for the orchestrator, 2026-12-30

## Decision

The daily sync ran out its 300 seconds in production the first time it had a year of Venmo rows to pair. The cause was not the database: it was the write path's own checks, done over and over.

- **The root cause.** Every change through the write path checks the whole ledger twice (before and after). Two of those checks scanned every row for every row: what's linked from each payment (`leftOnPayment` looked its row up by scanning) and each row's refunds (`refundsOf` filtered every row). At 3,000 rows one check read rows about 8 million times. Pairing made each pair as its own change, so 72 card payments took 348 seconds on made-up data at Ben's size (about 5 s a pair), and the 237 Venmo pairs ran for over 40 minutes without finishing: more than 10 s a pair, since each pair checks the whole ledger at its size then. Every change you make in the app paid the same price: seconds per tap at this size.
- **Fix 1, where it lives: the checks read one index.** `indexLedger` (in `@tab/ledger`) builds rows by id, each charge's refunds, what's settled on each share and what's linked from each payment in one pass, and `check` (and the write path's `invalid`) read it. Same answers (a random-case test compares it to the scanning lookups); it grows with the ledger, not its square. One check at 3,000 rows: about 5 ms.
- **Fix 2: the sync's changes go in one batch.** `applyChanges` plans each of the sync's changes (pairs made, pairs taken apart, labels moving to a new version) in turn, each with its own history entry, patches and time, exactly as one at a time would, and runs the checks over the whole state once, on the result. If the result would break a rule, each change is checked on its own so only the bad one is refused. The net patches are written together and every history row in one insert. Undo still works entry by entry. Who made each pair (you or Tab's rule) is worked out change by change from each entry's own patches (`pairOwners`), so a pair you made stays yours even when one sync moves both its rows to new versions.
- **Fix 3: rows in batches.** One insert per page, one update for removals and one for old versions stepping down (labels move to new versions page by page, before a later page can drop one); which rows carry labels is one query. A sync's round trips now depend on what Plaid sends, not on the history: about 30 per login for a daily sync over 3,150 rows (57 for both logins), the same at one year as at two (a test pins it).
- **One login can't sink the run.** The daily sync runs each login as its own unit (its own transaction; four at a time; a user's logins take turns on the write path's lock), keeps a failure as that login's `sync_error`, answers with what each login did, and with 500 when any failed, so Vercel's cron log shows it. A Plaid call stops after 30 seconds (`TIMEOUT`).

## Why this and not something else

- Raising the time limit, or running pairing in the background, would hide a cost every tap in the app also pays. The checks were the cost; fixing them fixes both.
- Batching without fixing the checks would still leave each user change slow; fixing the checks without batching would still make a pairing run cost one whole-state pass per pair (about 50 ms each at this size: 12 seconds for 237 pairs). Both are needed.
- Loading state once per user across logins would put two logins in one transaction, so one failing bank would roll back the other's rows. Each login keeps its own transaction (rows and their pairs land together, D3); a daily sync loads your state once per login, and once more only when labels move.

## Worked example

Made-up data at Ben's size: 2,650 bank rows on 5 accounts and 519 Venmo rows, Venmo read as checking until now (as production was). The first daily sync after Tab knows it's Venmo makes 237 pairs.

| | Before | After |
| --- | --- | --- |
| First bank sync (2,650 rows, 72 card-payment pairs) | 348 s, 616 queries | about 1 s, 119 queries |
| Daily sync, both logins (237 Venmo pairs) | not finished after 43 minutes (more than 10 s a pair) | about 1–2 s, 57 queries |
| A ping with 3 new rows | — | under 1 s, about 60 queries |
| One `check` at 2,000 rows | 8.3 million row reads, 7.7 s | under 20,000 reads |
