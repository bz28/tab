# To review keys, and how a transfer tie is picked (2026-12-29)

**Decided by:** the PR 8 builder agent, 2026-12-29

## Decision

On a laptop, J and K move through Activity, O opens a row and S goes to its shares (since the [Paper redesign](2026-12-29_paper_redesign.md): S opens Split, and Z undoes the last Looks right). Enter clears the row in To review (✓ Looks right) and opens it everywhere else. A transfer tie is a card where you pick which row the bank row is the same money as (saved through the write path with `pickTie`), or "Neither" (also `pickTie`, so the question doesn't come back); a row with an open tie can't be marked ✓ until you pick. Transfer pairing (PR 6) finds the ties on every load; the card shows whatever `readTab` returns.

## Why

Clearing To review is the job you repeat most, so its key is the one under your hand. Blocking ✓ on a tie keeps rule 5: Tab never guesses which money is the same.

## Worked example

Chase shows VENMO PAYMENT −$32 on Dec 21, and you sent Jordan $32 on Dec 19 and Alex $32 on Dec 20. The card asks which one; you pick Alex's. The Chase row becomes a transfer and leaves your totals; Jordan's $32 counts on its own; the pick shows in history with Undo.
