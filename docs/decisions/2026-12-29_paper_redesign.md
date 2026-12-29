# The Paper + Friends look, sheets over the screen, and swipe to review (2026-12-29)

**Decided by:** Ben approved the "★ Hybrid" design (Blob design "Tab: UI directions (ranked)"), Dec 29; built by the redesign PR's builder.

## Decision

- **Look:** warm paper (#F6F3EE) and ink (#1C1A17), Instrument Serif for the big numbers and Instrument Sans for everything else, served by the app itself (`next/font`). Money in is green; spending stays ink (a charge isn't "bad"). Amber only where something waits for you. Dark mode is "Night" (#0E0F12, never pure black). Every text color passes 4.5:1, and the J8 tests check the badges and buttons.
- **Friends have faces:** a colored circle with their initial, its color picked by a stable hash of the name from eight colors, each readable with white text. A merchant gets the bank's logo (Plaid's `logo_url`) when it sent one, else its initial on a tile of the same palette.
- **The logo is read, not stored again:** the raw row already holds `logo_url`; `loadState` reads that one field in the database (`raw->>'logo_url'`), keeps it only if it's an `https:` address, and never selects the raw JSON. No migration, and the stored row stays exactly as it came in.
- **Split, Link and a share open as a sheet over the screen you came from** (Next's intercepting routes in an `@sheet` slot, drawn with Vaul, shadcn's Drawer): a bottom sheet on a phone, a side panel on a laptop. Opened by its address (a reload, a shared link, the tests' `goto`), the same content is a page, as before. Same routes, same server actions.
- **To review swipes:** right is Looks right, left opens Split. The ✓ button stays, for anyone who doesn't swipe and for keyboards. Looks right is optimistic: the row leaves at once and comes back if the save fails. Every notice, with its Undo, stays 5 seconds; no confirm dialogs, since everything can be undone. On a laptop J/K move, Enter clears, S splits, Z undoes the last one.
- **Request on Venmo** is a prefilled link (`venmo.com/?txn=charge&recipients=…&amount=…&note=…`) that you check and send in Venmo; Tab sends nothing. It shows only when the person has a Venmo username and owes you something.
- **Words stay the plan's:** Home says "Your spend", not the mockup's "You spent", and its quiet line uses "total paid" and "paid for others", each with its ⓘ.

## Why

Ben picked the hybrid of the three directions: Paper's calm and the Friends direction's faces, because the app is about money between friends. Sheets over the screen keep your place in To review, which is where Split is used most; keeping the pages means nothing that links to them breaks.

## Worked example

In To review on a phone, you swipe Bar Goto left: the Split sheet slides up over the list. You tap Sam's face; the sheet shows $32.50 each, worked out by the server. Save, drag the sheet down, and you're back on the list where you were, Bar Goto now "split 2".
