# Card payments pair only with rows that pay a card (2026-12-29)

**Decided by:** the orchestrator, from what Ben saw on his first real data, 2026-12-29 (tightens [Transfer pairing](2026-12-29_transfer_pairing.md))

## Decision

A card's "Payment Thank You" can be the same money as a checking row only when that row pays a card: its words say card, credit or autopay, or the bank files it as a credit card payment. A payment to or from a person through an app (Zelle, Venmo, Cash App, PayPal) never is, on either side. When the checking row names a card's last four ("ending in 8811"), they must be this card's; it also never names another of your cards. "Payment" alone is no longer enough. Ties are worked out on every read, so they follow the new rule as soon as it ships. Pairs are stored: at each sync, a card-payment pair Tab made that the rule no longer allows comes apart (unpaired through the write path as the sync, with history), so each row counts by its own type again. Pairs you made by hand stay.

## Why

On real data, +$300 on a card was offered as possibly the same money as two Zelles to friends and a payment to a different card, all for $300 that day: "payment" is in all of them.

## Worked example

Dec 10 in the made-up December: Sapphire ··4821 "Payment Thank You-Mobile" +$300; checking "Zelle payment to Alex Chen" −$300, "Zelle payment to Sam Park" −$300, "Payment to Chase card ending in 8811" −$300. None of them is this card's payment: no tie. Add "Payment to Chase card ending in 4821" −$300 and it pairs on its own.
