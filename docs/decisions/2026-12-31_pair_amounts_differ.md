# A pair whose amounts came to differ: keep it, and ask (2026-12-31)

**Decided by:** the orchestrator, 2026-12-31, with Ben's standing go-ahead (from the accuracy work, PR #38's review: a paired pending row can post at another amount). Built by the follow-up PR to #38.

## Decision

Tab pairs two rows only at the same amount. When one side later comes to another amount (the bank sends a new version of it, or a pending row posts at a different amount and its pair moves with it), Tab:

- **keeps the pair**, so the money never counts twice in the meantime, and never unpairs on its own;
- **asks** on the pair's hidden row, in To review and on the payment's own screen: "Still the same money? Chase Checking ··0193 shows $34.00, Venmo shows $32.00." **Keep paired** or **Not the same money**.
- **Keep paired** (`keepPair`) records the two amounts you kept it at, through the write path with history and Undo. Tab asks again only if either amount changes after that. It carries the amounts you saw: if the bank changed one since, it's refused ("The amounts changed since you looked: check them again").
- **Not the same money** is Unpair: each row counts on its own by its type, and the two are kept apart (D7).

The sync's re-check of card pairs an older rule made (D9) reads only the rule's shape (words, accounts, last four), never the amount, so a card payment whose side changes amount is asked about too, never taken apart. The question is derived on every read (`pairChecks`), like ties: nothing stores it, so it can't go stale. What's stored is only your answer (`labels.pair_kept` on the hidden row, moving with the row to its next version).

## Why

Unpairing on a mismatch would count the same money twice the moment one side changes (often only until the other bank's sync catches up), and keeping it silently would hide a real change. The amount is the pair's evidence; when it changes, only you know whether it's still the same money (a tip, a fee, or a different payment). Asking, with the pair kept meanwhile, keeps rule 5 and never guesses.

## Worked example

Dec 13 Sam's Venmo −$32.00 is paired with Chase's VENMO PAYMENT −$32.00, still pending. Chase posts it at −$34.00 (a $2.00 fee). Total paid stays $32.00 (the Venmo counts, the Chase row is hidden), and To review shows the card. Keep paired: the card goes, with Undo. Had you tapped Not the same money, the Chase row would be Spending again and Total paid $66.00.
