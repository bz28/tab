# Expected rows (2026-12-28)

**Decided by:** Ben, 2026-12-28

## Decision

Expected rows (logging a charge before the bank shows it) are a later phase.

## Why

The plan gives no reason. The evident one: phase 1 works only from rows the bank and Venmo actually send, which keeps rule 1 (rows stored exactly as they came in) simple. Expected rows would add a second kind of row that has to be matched up later.

## Worked example

You pay $90 on your card at a bar tonight, but the bank won't show it until tomorrow. In phase 1 you wait: tomorrow the row arrives in To review, and you split it then.
