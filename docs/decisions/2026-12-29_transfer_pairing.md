# Transfer pairing: what counts as evidence (2026-12-29)

**Decided by:** the orchestrator and the PR 6 builder agent, 2026-12-29

## Decision

Tab pairs two rows as the same money only by these exact rules, and only when each row has exactly one possible match; two or more is a tie you pick, never a guess.

- **Venmo and your bank.** The bank (or card) row's name says Venmo (VENMO PAYMENT, VENMO CASHOUT), the amounts match to the cent, the rows posted within 3 days, and the money went the right way round: a payment from your bank is money out on both rows; a transfer to or from your bank goes opposite ways, and then the Venmo row itself must say it moves your money (a transfer, cash out, or money added). A friend paying you on Venmo is never the other side of a bank Venmo debit.
  - When the Venmo row names an account ("paid from Chase Checking ··0193", read by its last four or its whole name), the bank row must be in that account. "Venmo balance" means no bank row is expected, and an account Tab doesn't have means no pair.
  - When it names none (Plaid may not send it), the bank row saying Venmo is the evidence.
- **Card payments.** Money in on a credit card whose name says payment, and money out of checking for the same amount within 3 days whose name says payment or card and doesn't name another of your cards.
- **What pairing never overrides.** A row you decided about, on a side pairing would make a transfer: a type other than its own (Spending for money out, Payback for money in) or Transfer, a split with someone, a refund, a link from it, or "the rest is income". A category alone (or a mapping of the bank's category) isn't a decision about whether it's the same money, so it doesn't stop a pair. Also left alone: pending rows (they pair once posted); rows the bank dropped; rows already paired; and two rows you kept apart.
- **Kept apart.** Unpairing, picking "neither", and undoing a pair Tab made all keep those two rows apart: Tab never pairs them again on its own. You still can, by hand. "Neither" is stored as the tied row kept apart from every candidate it had.
- **Ties are derived, never stored.** A tie is exactly what the rules find on your rows, labels, links, pairs and kept-apart rows right now: computed every time your data is loaded and after every change and undo. No change can leave one stale (splitting the tied row yourself ends its tie; undoing that brings it back), and a tie has no history line of its own; your pick does. A tied row stays in To review until you pick, whatever else you edit on it. (Reviews of an earlier version, which stored ties and refreshed them around each change, kept finding kinds of change that left a tie stale; deriving them ends that class of bug.)
- **Who.** The sync's run writes pairs as `sync`, one history entry per pair; the pair is stored as made by Tab's rule. Rows from before Tab are paired too.

## Why

Venmo paid from the bank is the most common case, and Plaid may not say which account paid, so requiring the named account would leave most Venmos double counted. A bank row that says Venmo, the same amount and a short window is exact enough to pair when there is only one candidate; when there are two, only you know. A named account, when there is one, is better evidence, so it must agree.

## Worked example

Dec 19 you Venmo Jordan $32 and Dec 20 Alex $32, neither saying which account paid. Dec 21 Chase shows VENMO PAYMENT −$32. Both Venmos could be that row, so the Chase row has a tie and Tab asks; you pick Alex's. The Chase row becomes a Transfer and leaves your totals; Jordan's $32 counts on its own. Had you picked "neither", the Chase row would count on its own and Tab wouldn't ask again.
