# Modified rows are new versions (2026-12-28)

**Decided by:** the orchestrator, 2026-12-28

## Decision

A stored row is never edited, even when Plaid reports it "modified". The modification is stored as a new row with the same provider id and the next version number, and the old row is marked superseded, pointing at the new one. The database allows exactly that (once, and only to the next version); every other change except marking a row removed is refused.

## Why

Rule 1 says rows stay as they came in, and history should show what the bank said when. Versions keep both. Labels move from the old version to the new one the same way they move from a pending row to its posted row (PR 5, with the ledger's carry-over).

## Worked example

Chase sends Whole Foods -$86.40 (version 1). A day later Plaid says it's really -$84.60. Tab stores version 2 at -$84.60 and marks version 1 superseded by version 2. Only version 2 counts; your Groceries label carries over.
