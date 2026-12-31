# Drafted shares in every payback list (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 (a split drafted in To review was nowhere in a payment's Link sheet); built by the payback-drafts PR's builder.

## Decision

Every payback list (the money-in card, the Link sheet, a person's Paid me back) shows the sender's **open shares first** ("Sam's open shares"), then every purchase, newest first, with the filter. A share that exists only as a draft in To review shows too, marked **Drafted in To review**. On a To review card, linking to it is a draft like any answer, and Save saves the split, then the payback (`confirmOrder`: spending before money in). Anywhere else, a drafted share can't be picked: it says the split isn't saved yet and offers **Open in To review** (the payment's payback card when it has one, else the card whose draft makes the share). Link on the screen of money in opens its To review card when that card is its payback card (a match to pick, or a pending pick, opens the Link sheet) (`linkHref`).

## Why

Two roots, each fixed where it lives. The sender match is the sender-names PR's. This one: the lists outside To review read only saved state, so a drafted split was invisible to them. Now there is one way to see drafts on top of your state, `plannedState` (the write path's own plan of To review's drafts, which the card already used), and `purchasesFor(planned, saved)` marks which shares are only drafted. A share that doesn't exist yet is never linked from outside the queue: a payback there would be saved against nothing. Inside the queue both are drafts, and Save already orders them.

## Worked example

Dinner at Lupa −$90.00, drafted as split with Sam. Sam Park Venmos +$30.00. On that payment's card, Something else: "Sam's open shares" lists Dinner at Lupa, Sam owes $45.00, Drafted in To review. Tick it ($30.00), Next, Save: the split is saved, then the payback; Sam owes $15.00 on the dinner. Opened instead by its address, the Link sheet shows the same line, and tapping it says "Sam's share of Dinner at Lupa is drafted in To review, not saved yet" with Open in To review.
