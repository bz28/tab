# The one write path: slots, exact undo, and what it decides (2026-12-29)

**Decided by:** PR 4 builder (labels and history), 2026-12-29

## Decision

- Every change is planned as a new state with the ledger's math, checked with `check()`, and saved as **patches**: each piece of state it touched (a row's labels, one settlement, a category…) with its exact before and after, in one history row. Undo writes the befores back only if nothing it touched changed since; otherwise it says to undo the newer change first. An undo is a history row too, and can be undone.
- A type has to fit the money's direction: Spending is money out; Income, Payback and Refund are money in; Transfer is either. A Refund is made by picking its charge.
- When a row stops being something (a payback becomes Income, a purchase becomes a Transfer, a person leaves a split), what no longer fits **comes loose**: it's removed, flagged on the row it came from, and never re-applied elsewhere. Touching that row again clears the flag.
- Pairing two rows: if the money went opposite ways (between your accounts), both become Transfers; if it's the same payment seen twice (a Venmo and the bank row that funded it), only the hidden row does. Unpairing puts a paired side back to Spending or Payback.
- Mapping a bank category changes future rows only: rows already here that you never touched get their current category written down first.
- One write at a time per user (a database lock), so two changes can't both pass the checks on the same old state.

## Why

Rule 2 asks for one write path with history and exact undo. Storing whole slots, rather than a description of the change, makes undo exact by construction and lets every later change kind reuse it. The loose-and-flag rule follows the ledger's own: money never moves on its own.

## Worked example

You split $200 tickets four ways and link Jordan's +$25 Venmo to his share. Then you remove Jordan. The history row holds the tickets' labels before and after, and the link before (and nothing after). Jordan's Venmo now shows "$25 left" with a flag. Undo puts the four-way split and the link back exactly, and the flag goes.
