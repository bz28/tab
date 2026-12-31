# Split and Link screens: live numbers from the server, and how Remove works (2026-12-29)

**Decided by:** PR 9 builder (Split and Link screens), 2026-12-29

## Decision

- **Every number on the Split, Link and share sheets comes from the server.** As you edit, the sheet asks `preview` (a server action) what the change would do: it runs the one write path's planner and checks on your saved state and returns the row as it would be, the link pieces and what would come loose, or the refusal in words ("$30.00 gap", "$10.00 over"). Nothing is written. Save then sends the same change for real. The screen parses what you type into cents and shows what it's told; it adds nothing up.
- **Removing someone** (superseded on 2026-12-31 by [Editing a row](2026-12-31_editing_a_row.md): evenly, the odd cent on you, saved or still being edited) from the split you have saved is the plan's rule (`removePerson`): their share spreads across everyone left, you included, in proportion, and a payback that paid it comes loose and is flagged with **Relink it**. Once you've changed the amounts on screen, Remove just takes their line out and the gap shows, because there's no saved split to spread from.
- **A payback that came loose** is flagged on its payment and on the purchase it left, until it's answered: relinked from the payment (while it can still pay shares back), settled again on its share (linked, paid in cash or on me, which clears any flag naming that share), or marked **It's handled**, a change of its own (`dismissLoose`) that answers just that one flag, with history and undo. "Relink it" shows only where there's something to relink. (Review rounds 2–5 each found a flag that couldn't be cleared or cleared too much; this is the simple rule they converged on.)
- **Link a payment to a person** shows each piece (oldest share first). **Change an amount** turns those pieces into picks with their amounts filled in, so changing one piece by hand is one save, not an unlink and a link.
- **Picks without a typed amount** are filled by the server in the order you ticked them; a typed amount stays as typed.
- A sheet is a page of its own (`/activity/[row]/split`, `/link`, `/share/[person]`), so Back works and a row's screen, People or a flag can open it. While a save is on its way back the sheet stays still, so no edit is lost when the saved sheet arrives.

## Why

"No money math in the UI" and "Save waits until it adds up" pull against each other unless the server answers as you type. Asking the planner itself means the preview and the save can never disagree.

## Worked example

Whole Foods $86.40 is split four ways ($21.60 each) and Jordan's +$25 Venmo pays his share. You tap ✕ on Jordan: the sheet shows $28.80 each and "When you save: Jordan Lee's $21.60 payback is no longer linked". You save; the flag stays on Whole Foods and on the Venmo, with Relink it. On the Venmo you pick Jordan: one piece, his Lilia share, $20.00, "$5.00 left". Save, and the flag is gone.
