# Money math details (2026-12-28)

**Decided by:** PR 3 builder (money math), 2026-12-28

## Decision

- **Leftover cents** go to the first people in the split, one each (you first, if you're in it). In proportional spreads they go to the largest remainders, ties to the earlier person.
- **Adding someone** to an even split re-splits it evenly. Adding someone to a custom split gives them $0, to fill in by hand.
- **Unlinking** leaves the money in as a Payback with "$X left"; it doesn't turn back into Income on its own.
- **Untouched money in** counts as Income, as the bank sent it, until you link it or say otherwise. Untouched money out is your Spending.
- **Totals are positive cents** (your spend $60 is `6000`); rows keep the sign rule (money out negative).
- **Dates:** a row counts on the day you made the purchase, in your time zone (New York for Ben), not the day it posted.

## Why

Each is the simplest rule that keeps shares adding up exactly and never guesses for you.

## Worked example

$100 three ways: you $33.34, Alex $33.33, Sam $33.33. Alex's $50 Venmo linked to his $33.33, then unlinked: the Venmo shows "$50 left", not $50 income.
