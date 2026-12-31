# People you add, and what money in paid for (2026-12-30)

**Decided by:** Ben, after testing the review cards on his real data (Dec 30, 2026): the money-in design ("what did they pay you back for?"), "Paid me back" on a person's page, and the UX audit's money-in findings; built by the feat/people PR's builder.

## Decision

1. **One reader for a row's name** (`apps/web/src/lib/row-name.ts`, run once as Tab loads rows). A Venmo row's name holds its note (`Sean Diaz "coffee run ☕"`): the person is the text before the first ` "`, the note is the quoted text up to the closing quote. A bank's Zelle row ("Zelle from Alex Chen", "Zelle payment to ALEX CHEN WFCT0…") keeps its name and says who it's with (`party`). Every screen, search and the sender match (`senderOf`) read the result; the stored row is never changed (rule 1).
2. **Money in asks what's true.** The sender owes you: "Is Alex paying you back?" with their shares, named by purchase and person ("Alex's share of Los Tacos No. 1"). Otherwise: "What did Sean pay you back for?" over every purchase, newest first, all history, filtered by name, nothing ranked or pre-picked. Picking purchases is one change, `paidBackFor` (`@tab/ledger`'s `paidBackFor`): on each purchase what the sender owes is paid first, the rest becomes their share out of yours, and the payment is linked to it; someone new is added by name in the same change. The amounts must add up to the payment unless you choose to leave the rest on it ("$X left"). Income or a gift, Transfer and Refund are named buttons. The Link sheet uses the same flow; its old tabs (A person · Pick purchases · Not a payback) and dead ends are gone.
3. **People can be added, renamed and removed**, each one change with Undo: + Add person (optionally "they already owe you $X", a starting balance in the same change, `createPerson.owes`), Rename, Add what they owed before Tab, and Remove only for someone nothing mentions (`deletePerson`).
4. **Paid me back another way** reuses the cash settlement: one `paidAnotherWay` change records a payment (day, how, note: `cash_payments`) and its pieces, cash settlements tagged with its id, oldest first or the shares you tick. Its amount is its pieces added up, never stored. Editing replaces its pieces; a payment whose last piece comes off goes with it.

## Why

Ben's money-in card asked "Is someone paying you back?", told him to "tap who sent it" with no one to tap, and showed "No one owes you anything" as a dead end, because the Venmo name carried its note and matched no one, and People only grew by splitting. Each fix sits where its cause lives: the name is read in the one place rows are read, so search, lists, the card and pairing all see "Sean Diaz" (and a note saying "transfer" no longer looks like a cash out to the pairing rules); the question becomes one the ledger can answer exactly (a share plus a link, rule 4 checked by the write path); and a person is made by the one `createPerson` every flow calls. Zelle is the same root cause (the person sits inside the bank's words), so it's the same reader, not a second rule.

**What else the cause touched:** the pairing rules read `row.name` (Venmo's notes no longer reach them); split suggestions group by merchant name (Venmos to one person now group however their notes differ); search reads the note too. Linking another person's share ("Alex pays for Sam") moved to that share's own sheet, which still links any payment.

## Worked example

Island Grind −$173.65 on the Sapphire card. Sean Venmos +$47.00, "coffee run ☕". The card reads "Sean Diaz", the note small, and asks "What did Sean pay you back for?" ("Sean Diaz is new to Tab: saving adds them to People"). Tap Island Grind: $47.00, "Adds up to $47.00 ✓", Save · Next. One history entry: Sean added, Island Grind split you $126.65 / Sean $47.00, the $47.00 linked. Your spend on it is $126.65; Sean is settled. Undo removes all three.
