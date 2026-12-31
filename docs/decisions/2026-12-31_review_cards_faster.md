# Review cards, faster and without surprises (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 (the product pass's Batch 3, with his calls: keep the "2 or more past splits" pre-tick, but fix the Sweetgreen one at its root; start simple); built by the review-cards PR's builder.

## Decision

- **A pre-tick is weighed against your visits.** Tab pre-ticks someone when you split this merchant with them on 2 or more other rows **and** on more than half of your rows there that you've answered. The card says both: "you split Lilia with them 3 of 4 times".
- **The category search picks what you see.** Likely ones first (the bank's guess, this merchant's last two), then all A–Z. ↑ ↓ move a highlight, Enter picks it (the first match to start). **Create “x”** is a line of its own, after the matches, so Enter only creates when nothing matches. The same picker is on the card and on a row's screen.
- **No category isn't left behind.** A money-out card with no category says "No category · pick one". The summary lists those answers first, under **Still no category**.
- **A "which one is the same money" card comes before the payments it's about,** dated by the earliest of them.
- **Faces never cut a name** on a laptop. A long name wraps to two lines.

## Why

- **Sweetgreen.** The product pass's made-up history had three big dinners at Sweetgreen split with Jordan, among many solo salads there. The old rule counted only the evidence for a split (3 ≥ 2) and never the evidence against it (every visit alone), so a $17.45 salad came up split. The root fix weighs both sides with the same data and no new guess. An amount cutoff would have been a second rule on top that still fails a small split. A row still in To review is "just me" only until you answer it, so it doesn't count against a split (one already split there counts like any split), and every screen weighs against the same To review, so the card and the Split sheet agree.
- **Enter made categories.** Enter created whatever was typed unless it was an exact name. Now Enter does what the highlight shows, the way every combobox works.
- **The tie came too late.** It was dated by the Chase row (Dec 21), after both Venmos it's about. By then you had already answered them one by one.

**Left out, on purpose:**
- **Hiding Income and Transfer on money-out cards.** Categories are your own names. Tab has no "money in" flag on them, so hiding by name would be a special case. With the likely ones first, they're no longer in the way.
- **Home's "need a category" counting only unreviewed rows.** That nudge is exactly the No category list it opens. The card and the summary now catch a missing category before it's saved, so the nudge only shows rows you chose to leave without one.

## Worked example

Sweetgreen −$17.45 on Dec 28. Earlier you split 3 Sweetgreen dinners with Jordan and went alone 5 times. That's 3 of 8, so Jordan isn't ticked, but his face is still first. Lilia −$96.00, split with Alex 3 of 3 times: Alex is ticked, and the card says "you split Lilia with them 3 of 3 times". In the category search, type "gift" and press Enter: you get Gifts. Nothing new is made.
