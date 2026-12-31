# Money in at real size: nothing ticked, no list before a sender, the main button in view (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 (the product pass's Batch 2, with his call: "dont do suggestions yet"); built by the money-in PR's builder.

## Decision

- **Nothing is ticked for you on a payback.** A money-in card lists the sender's open shares, **newest first**, none ticked: no oldest-first fill, no exact-amount tick. The main button says **Link · Next** until you tick one, then **Yes, link $30.00 · Next**. The "What did Sam pay you back for?" list does the same: Sam's open shares on top, newest first, nothing picked.
- **No one said yet, no purchase list.** Money in with no sender (a bank's "Mobile deposit", or a name that isn't anyone's yet) asks **"What's this $500.00?"**, with **Income or a gift · Next** as the main button (↵) and **Who is this?** under it for someone paying you back. The purchases show once you say who sent it, on the card and on the Link sheet alike (`PaidBackFor` shows nothing without a sender).
- **The heading names the person and how:** "Alex Chen paid you · Zelle" (from the one row-name reader: `party`, and `via` for a bank's Zelle row), "Alex Chen paid you" for a Venmo; a bank's own words stay its name ("Mobile deposit").
- **The main button is always in view** on a review card (sticky at the bottom of the screen), and the list of every purchase scrolls with the card, 25 at a time with **Show 25 more** (fewer at the end; a pick further back stays shown, and isn't counted again), never a scroll inside a scroll.

## Why

At two years of history, the old fill ticked a share from 2025 over a share of exactly the payment from yesterday, and a deposit opened on a list of every purchase with "What did this payment pay you back for?". The root was that the card guessed (which shares, that there's a payback at all) where only Ben knows. Taking the guess out, rather than adding a better guess (exact amount first), is the simplest rule that can't be wrong, and it's Ben's call. Newest first puts the share a payment is most often for (a few days old) on top, where the guess used to put the oldest. The purchase list needs a sender to mean anything (their open shares, what they owe), so it waits for one, and the likely answer for money from no one, income, becomes the main button.

The sender match itself didn't change: a bank row named exactly as one of your people (Plaid sometimes names a Zelle by its counterparty alone) still matches by name, and a bank's own words are never offered as a new person (the sender-names decision).

## Worked example

Alex Chen's Zelle +$110.00 on Dec 14: "Alex Chen paid you · Zelle", "Is this Alex paying you back?", his share of Los Tacos No. 1 ($40.00, Dec 10) first and what he owed before Tab ($40.00, Nov 30) under it, neither ticked; the button reads **Link · Next**. Tick the tacos: **Yes, link $40.00 · Next**, $70.00 left over. The Mobile deposit +$500.00: "What's this $500.00?", ↵ drafts it as Income.
