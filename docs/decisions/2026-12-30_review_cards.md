# To review, one card at a time, and Sync now (2026-12-30)

**Decided by:** Ben approved the design "Tab: To review flow (card by card)" on Dec 30, 2026; built by the review-cards PR's builder.

## Decision

To review is its own screen (`/review`): a queue of cards, oldest first, one at a time, opened from Home's bar ("18 to review · about 2 minutes · 4 look like splits", Start or R). A money-out card asks "Who was this for?" with faces; a money-in card asks "Is Alex paying you back?" with that person's open shares ticked. The main button names what it saves ("Split 3 ways · Next", "Yes, link $78.00 · Next"), and each save is one change through the one write path, so Undo (the bar, for 5 seconds, or ⌘Z) undoes that history entry. Activity loses its To review view, the ✓ Looks right button and the swipes; it stays the place to browse and fix anything. Accounts gets Sync now.

## Why

Ben found To review unintuitive: a filter on Activity with Looks right on each row, Split and Link buried in sheets, no suggestions and no progress. It never asked the real question. A card asks it, suggests who, and shows how far you are.

- **Suggestions are a rule, not a guess.** A face is pre-ticked only when you split that same merchant with that person on 2 or more other rows, and the card says so. The rest are ordered by how often, then how recently, you split with them. Money in matches the sender only by their exact name (Venmo gives it); no exact match, and the card asks. All of it is computed on read in `@tab/ledger` (`suggestSplits`, `suggestPayback`, `fillShares`): pure, tested, nothing stored, nothing saved until you press.
- **The next card waits for the save.** Each card is worked out from the ledger as saved. Showing the next card before the last save was read back let a payback card offer a share that save had just paid (the write path refused it, but the card was wrong). So a card advances only once its save is read back; presses meanwhile do nothing and the button says Saving…; and if it can't be read back at all, the queue says "Saved" and offers Reload instead of a card. A few hundred milliseconds per card, for a card that's always right.
- **Your place is the browser's.** Done and skipped cards for this run live in sessionStorage (row ids and the undo bar's words only), so Close and Skip keep your place and coming back starts at the first card left. The server still wins, in both directions: a done card whose row is back in To review is back in the line (undone anywhere), and the card on screen whose row has left To review (its category saved) counts as done. While a save can't be read back, the run isn't measured against the stale screen at all. Nothing about the queue is in the database.
- **Sync now uses /transactions/sync only.** Plaid's `/transactions/refresh` (ask the bank for new data now) is a separately billed add-on, not in Transactions by default ([Plaid's help](https://support.plaid.com/hc/en-us/articles/15373384920599)). It's left out: no new cost without Ben's OK. Sync now pulls whatever Plaid already has, at most once a minute per login (`plaid_items.sync_requested_at`, claimed in one UPDATE so two taps can't both sync). The copy says so: "Tab checks your bank a few times a day and every morning; Sync now checks right away."

## Worked example

Lilia −$96.00 is first in the queue. You split Lilia with Alex on Dec 5 and Dec 12 (both paid back since), so Alex is ticked: "Alex is ticked: you split Lilia with them 2 times." Tap Sam: "Split 3 ways · Next", $32.00 each. Press it: one `splitEven` change, one history entry; the bar says "Lilia split 3 ways · Alex and Sam owe $32.00 each" with Undo. Next, Alex Chen +$78.00 on Venmo: his share of this Lilia, $32.00 (oldest open), and Ticketmaster $50.00 are ticked as far as $78.00 goes ($46.00 of Ticketmaster, $4.00 stays open), left over $0.00. "Yes, link $78.00 · Next".
