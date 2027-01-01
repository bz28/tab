# Paybacks through a row the bank dropped, and screens that agree (2026-12-31)

**Decided by:** the orchestrator, with Ben's standing go-ahead, from the accuracy audit (findings 3, 5, 6, 7, 8, 9), Dec 31, 2026; built by the fix/accuracy-settlements PR's builder.

## Decision

- **One definition of what's paid back.** A settlement (a link, cash, or on me) counts only while every row it goes through is here and not dropped by the bank: its share's row, and for a link the payment it came from too (`settlementCounts` in `@tab/ledger`). What's settled on a share, what's linked from a payment ("$X left"), a person's card, Owed to you, People, Home and every check read it, so no screen can count it differently.
- **It stays, and it's flagged.** The settlement isn't deleted when the bank drops a row: it counts again if the dropped pending row posts under a new id (`carryOver` moves it there), and screens show it (`droppedSettlements`, `droppedLines`) on the side that's still here, the payment or the purchase, and on the person's page, with Relink it and It's handled (which takes it off; no number moves).
- **A settlement needs its share.** Undo putting a split back lets go of what the share no longer holds, flagged to relink, as Just me does (the orchestrator's call, Dec 31: loosen and flag, don't refuse; `letGo`, the same step PR #40 adds after every change). Behind it, `check()` reports a settlement on a share that isn't there (`settlement-on-gone-share`), so nothing else can leave one for the database to refuse: it's refused in words ("Morgan Reyes's $40.00 starting balance is paid back: unlink it first"), and History says the same under an entry it can't undo.
- **What the bank's drop leaves stays named.** `check()` still names a settlement through a dropped row (`link-from-gone-payment`, `settlement-on-dropped-row`): the sync leaves those, the write path lets them be, and any change that would add one is refused.
- **Home's Owed to you lists every balance that isn't $0** under the ledger's net total, People's number; a negative one reads "You owe Sam".
- **One date reader.** Home's custom period and Activity's dates read the address the same way: real days only, the earlier first (`dayRange`).
- **Merging a category writes nothing on rows as the bank labeled them.** They follow the bank's map, which the merge moves, so they stay as is and keep the type the bank's words give them.

## Why

- Rule 4 says balances are computed. They were, but from two definitions: `owedOn` already said a dropped row owes $0, while the sums of what was paid back still counted settlements through it. A payback linked to a dropped pending charge turned Sam's balance into "You owe Sam $30.00", and a reversed Zelle still read as paid. Fixing it where settlements are summed (the ledger's index, its scans, the person card, and the trims that fit settlements to a share or a payment) makes every screen right at once; a fix on one screen would have left the others wrong. Keeping the settlement, rather than deleting it at the sync, is what lets a pending charge that posts under a new id pick it back up with the rest of its labels.
- The database's foreign keys were the only guard against Undo leaving a payback on a share it removed, so Undo crashed instead of saying why. Undo now does what any change does with a payback its share no longer holds (it comes loose, flagged), and the rule itself lives in the ledger's checks, where every change and every Undo already meets it.
- Home's list and its headline used two definitions of the same number (only positive balances, under a net total), so they didn't add up.
- A merge wrote full labels on untouched rows to move their category, which froze their as-is type from then on and made them look edited. Moving the bank's map moves them without that. (Remapping or archiving a bank category still writes labels on rows already there, on purpose, to keep their old category; keeping them as is there too would need labels that hold only a category: a follow-up.)

## Worked example

A pending $60.00 dinner at Made-up Bistro is split with Sam, and Sam's $30.00 Zelle is linked to his share. The bank drops the dinner; it never posts. Sam's card, Home and People read $0.00 owed (not "You owe Sam $30.00"), the Zelle is $30.00 not linked yet, and the Zelle's Link sheet and Sam's page say "The bank dropped Made-up Bistro: relink Sam Park's $30.00". Had the dinner posted instead under a new id, the link would have moved to it and Sam would still read settled up.
