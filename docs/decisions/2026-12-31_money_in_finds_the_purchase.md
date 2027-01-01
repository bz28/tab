# Money in finds the right purchase: by date, no dead ends, the card says what the list says (2026-12-31)

**Decided by:** Ben (standing rules: no smart suggestions, ordering by date is fine; never disable a main button), Dec 31, 2026; the ease-of-use audit's batch 2 (findings 3, 4, 9, 15), built by its builder.

## Decision

- **"What did Sean pay you back for?" is ordered by date, nothing else.** Sean's open shares first (as before), then, when he has nothing open from before Tab, **What Sean owed before Tab** as a line of its own, then every purchase **up to the day the money came in**, newest first, with the filter. Purchases after that day fold under **Later purchases · N** (closed until you open it; a pick there keeps it open). No amount ranking, no window of days, no guess.
- **Nothing is a dead end.** Ticking **What Sean owed before Tab** takes what's left of the payment (change it like any amount); saving adds that much as a starting balance for Sean, dated your start date, and the payment pays it, in the same change (one history entry, one Undo). **Leave it unlinked · Next** answers a payback you can't place yet: it leaves To review with all of it still to link ("$47.00 left"), and the summary says "left unlinked · $47.00 left".
- **The main button is never greyed out, and its reason is at the button.** Pressed with nothing picked, the card says why just above the main button ("Tap what Sean paid you back for"), which stays in view at the bottom of the screen, not under a long list.
- **The card saves what Activity says the payment is.** One rule (`asIsType`): money in that could be someone paying you back is a **Payback** waiting to be linked, which is what Activity lists ("Payback · $47.00 left"). So with no one said yet, the card's main button is **Who is this?** (it puts you in the search), and **Income or a gift** is a side button; income the bank calls income stays **Income or a gift · Next**. Before, the main button filed a payback as income.
- **A person's payments come first on their page.** Paid me back · Link a transaction lists **Sam's payments** (his own name, a name he goes by, or already linked to him: the one rule money in is matched by, `senderOf`), then **Other money in**. Part of a name is never a match (Samantha's payment isn't Sam's). The share sheet's list uses the same rule.
- **A name you told Tab shows who it is.** A Venmo or Zelle from or to "Sam P", once you said Sam P is Sam Park, reads "Sam P → Sam Park" in Activity and on the review card, and "Sam P is Sam Park" on its screen.

## Why

The audit's account had 2,491 payments: a payment from Oct 6 opened on Dec 31's pending charges, and nothing on the card said how to finish when the purchase was from before Tab or unknown. Date order is the one order that needs no guess (a payback is for something already bought), folding later purchases keeps them reachable (a dinner paid ahead), and "before Tab" and "leave it" are real answers the person knows, not guesses. The Income default contradicted Activity's own type for the same payment; the root was that the card had its own idea of the likely answer, so it now follows the row's type. The person page guessed from part of a name ("sam" in "Samantha"); it now uses the exact sender rule the money-in card already uses.

## Worked example

Sean Diaz Venmos +$47.00 on Mon, Dec 28. The card: "What's this $47.00?", main button **Who is this?**. Add Sean: "What did Sean pay you back for?" shows **What Sean owed before Tab · Adds it to Sean's page**, then purchases up to Dec 28 (Death & Co and Island Grind, Dec 26, first), and **Later purchases · 3** folded (Bar Goto, Dec 31). Press Save · Next with nothing ticked: "Tap what Sean paid you back for", right above the button. Tick What Sean owed before Tab: $47.00, "Adds up to $47.00 ✓"; Save: Sean is on People, settled, owed $47.00 from before Tab and paid by this Venmo.
