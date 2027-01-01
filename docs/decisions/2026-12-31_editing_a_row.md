# Editing a row: clear and complete (2026-12-31)

**Decided by:** Ben (removing someone spreads their share evenly, the odd cent on you; "start simple, no smart suggestions"), from the Dec 30 click-through of every editing flow; built by the feat/editing PR's builder.

## Decision

- **Removing someone spreads their share evenly** over everyone left, you included, the odd cent on you (`spreadEvenly` in `@tab/ledger`), for a saved split and for amounts you're still editing. An even split re-splits.
- **In a custom split you take whatever is left** (`restOnMe`): everyone else's share as typed, yours the rest of the row, so the shares always add up (rule 4). Type your own and that stops; then the sheet says "$5.00 left to place" (with Put it on me, since the ux3 batch 5) or "$5.00 over". Switching Even → Custom starts from the even amounts on screen, worked out by the same `evenShares` the server uses.
- **Refund is a type you pick.** `typesFor` is the one list the row screen offers and the write path accepts (money in: Income, Payback, Refund, Transfer). Picking Refund asks "Refund of which charge?": every purchase from on or before the refund's day with room for it, newest first, no ranking. The Link sheet's Refund opens the same sheet.
- **A refunded charge explains each share** from `refundedOn`: "$50.00 − $20.00 refund = owes $30.00".
- **Pairing has a screen.** A paired row shows the other row and "Not the same money: unpair". A type the pair can't keep (`pairBreaks`: the hidden row, or either side of money between your accounts) explains, and "Unpair and make it Spending" is one change (`setType` with `unpair`), so one Undo puts both back; the counted Venmo beside the bank row that funded it retypes freely. A transfer that isn't paired can be paired by hand from a plain list of same-amount rows within 10 days (`pairSides`): both going the same way, the transfer you start from is the copy and is hidden; opposite ways, both are transfers. The write path refuses to hide a row that counts behind one that doesn't, so pairing by hand can never count money nowhere.
- **A share's status comes from how it was settled** (`settledBy`: paid back vs on me), never from "open is zero". Paid in cash and On me are buttons on each open share; cash and on me aren't listed as links.
- **Every edit on the row screen says "Saved", with Undo**, for 5 seconds.

## Why

Ben's click-through found each of these confusing or missing: a paired transfer whose error said "unpair it first" with no Unpair anywhere, a refund row with no type selected, Custom throwing away the even amounts and leaving you to work out your own share, odd cents like $55.38 after removing someone, edits that saved silently, and an on-me share reading "Paid back". Each fix sits where the cause lives: the split rules in the ledger (one function each, used by the server and the sheet), the types in one list the write path checks, statuses from the settlement kinds.

`spreadEvenly` replaces the proportional spread for custom splits (B2 was "You $125, Alex $75"; it's now "You $120, Alex $80"): nobody expects $55.38, and Ben decided earlier that a removed share is split among the others.

## Worked example

Los Tacos No. 1, −$80.00, Even with you and Alex ($40.00 each). Add Sam: $26.67 / $26.67 / $26.66. Tap Custom: the fields hold exactly those. Type Alex $20.00: you become $33.34 ("the rest"). Remove Sam: his $26.66 spreads $13.33 / $13.33, so Alex $33.33 and you $46.67. Save. Then on the row: Alex's share "Owes $33.33" with Paid in cash and On me beside it; tap On me: "Saved · Undo", and it reads "$33.33 on me".
