# Undoing a link is obvious and does what you meant (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 ("how do I unlink a payment from someone, e.g. I linked a payment to someone but they didn't split with me"); built by the unlink PR's builder.

## Decision

- **Unlink sits on every link, where it's listed**: a payment's **Linked to** (the purchase, whose share, how much), each share on a purchase ("Paid back by …"), each payment on a person's page, and the Link and share sheets. A plain link comes off at once, with Undo.
- **A share records which payment made it.** "What did Sam pay you back for?" puts Sam on a purchase he wasn't on; that share keeps the payment's id (`Share.madeBy`, the `shares.made_by_transaction_id` column). A share Sam already had, that the payback only grew, records nothing. The record stays with Sam's share while he's on the row, through any other split change (`withShares` carries it), the purchase posting and the payment posting (`carryOver` renames it). A plain unlink clears it: you said he was in it.
- **Unlinking that link asks one question**: "This payment put Sam on Pietro's Pizzeria. Was Sam in it?" **Sam wasn't in this** unlinks and takes his share off in one change (`takeBack`); **Just unlink** keeps the share, owed.
- **What comes back goes where it came from.** On a split set by amount (every paid-back-for purchase is one, since it set Sam's amount), Sam's share goes back to your part. On an even split (you re-split it evenly with Sam on it), it re-splits evenly among everyone left.
- **A type that takes something away says what first**, worked out by the write path's own planner on the screen's state (`typeEffects`), so it's exactly what saving does: shares that go (a split purchase made a Transfer), paybacks that come loose, a payment's links that come off. A linked payment made Income, a Transfer or a Refund asks the same question for the shares it made (`takeShares` on setType and refund, one step: `linksOff`).
- **One step lets go of what no longer fits, for every change and Undo** (`letGo`): a payback on a share that's gone or smaller comes loose, flagged on the payment and listed on the person's page, and the history names it ("…, Alex Chen's $70.00 link came loose"), shown on every row the entry touched with the row it was made on named. A share's `madeBy` holds only while its link does (`withoutStaleMarks`), so however a link goes, the share is simply theirs after.
- **Inside To review**, before Save, nothing is linked: changing the answer on its card is the way.

## Why

The record is the only exact answer to "did this payback put Sam on the purchase?". Guessing from the amounts (Sam's share equals the link) is wrong as soon as anything else changes, and "never guessed" is the rule (rule 5's spirit). It sits on the share, the thing it describes, so it can't outlive the share or point at the wrong one, and it's one nullable column with a foreign key to the payment.

Returning the share to you rather than removing Sam the usual way is what makes "Sam wasn't in this" true. The usual removal spreads his share evenly over everyone left, which is right when you take someone out of a split you made; here the payback took Sam's amount out of your part, so spreading it would make Alex, who was on the dinner all along, pay $10.00 more. Taking it back restores the purchase exactly as it was before the payback (the random-case test pins that every balance and total returns).

Asking at a type change for the same reason: once the link is gone, the share it made can't be taken back with it, and removing Sam by hand would spread it.

What else the same cause touched: a split purchase made a Transfer dropped its paybacks with only "Saved" (the person's page then said settled while the payment said "$X left"); the Link sheet's Income and Transfer dropped every link of a partly linked payment without saying so, and now show only while nothing is linked; a Refund took links off without asking; and the screens' store had no Unlink action at all (one complete map now, `change-actions.ts`).

## Worked example

Pietro's Pizzeria −$60.00, split evenly with Alex ($30.00 each). Sam Venmos +$20.00 and you pick Pietro's: you $10.00, Alex $30.00, Sam $20.00 (made by that Venmo), linked. Sam wasn't there. Unlink on the Venmo's screen asks; "Sam wasn't in this": you $30.00, Alex $30.00, nothing linked, the Venmo "$20.00 left". Undo: all three shares and the link are back. Had you chosen Just unlink: you $10.00, Alex $30.00, Sam owes $20.00.
