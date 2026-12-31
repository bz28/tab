# Money math details (2026-12-28)

**Decided by:** PR 3 builder (money math), 2026-12-28

## Decision

- **Leftover cents** go to the first people listed in the split, one each, in the order they were added (you're usually first, since a split starts from you). In proportional spreads (a refund's) they go to the largest remainders, ties to the earlier person. Removing someone spreads evenly with the odd cent on you first ([Editing a row](2026-12-31_editing_a_row.md)).
- **Adding someone** to an even split re-splits it evenly. Adding someone to a custom split gives them $0, to fill in by hand.
- **Unlinking** leaves the money in as a Payback with "$X left"; it doesn't turn back into Income on its own.
- **Untouched money in** is unsorted: all of it shows as "$X left" (in To review, as "Link?" when it comes from a person), and it counts as income only once you label it Income or "not a payback". Untouched money out is your Spending: just you, the bank's category. (Decided by the orchestrator, 2026-12-28.)
- **Totals are positive cents** (your spend $60 is `6000`); rows keep the sign rule (money out negative).
- **A pending row posting:** the posted row takes the pending row's place; your labels, links and refunds move to it and fit the new amount. If the posted row already has labels of its own, Tab doesn't merge the two: it leaves the choice to you.
- **Dates:** a row counts on the day you made the purchase, in your time zone (New York for Ben), not the day it posted.

## Why

Each is the simplest rule that keeps shares adding up exactly and never guesses for you. Money in never counts as income on its own, and phase 1 shows no income totals, so leaving it unsorted loses nothing.

## Worked example

$100 three ways: you $33.34, Alex $33.33, Sam $33.33. A $50 Venmo from Alex that you haven't touched shows "$50 left", not $50 income. Linked to his $33.33 it shows "$16.67 left"; unlinked, "$50 left" again.
