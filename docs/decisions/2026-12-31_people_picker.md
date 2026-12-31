# One people picker, with a search you can see (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 ("we should be able to select and find any easily and intuitively"); built by the people-picker PR's builder.

## Decision

"Who was this for?" is one component, `PeoplePicker` (`apps/web/src/components/people/people-picker.tsx`), on both the review card and the Split sheet. It shows the four people you split with most (the review card's order, unchanged, now on the Split sheet too: `splitSheetFor` reads the same suggestion, so both screens show the same four), everyone ticked wherever they are in that order, and **See all N** for the rest, scrollable. Under the faces a search field, **Find someone…**, finds anyone by any part of their name; tap a result to tick them. When no one has the name typed, the last option is **Add "Name" as a new person**. On a laptop, / goes to the search, ↵ there ticks the top match (or adds the name when no one has it), and 1–9 tick the first nine faces shown. The old "+ Add" popover on the card and the Split sheet's own "Add someone" list are gone.

What a tick means stays the screen's: on the card it's part of the draft, on the Split sheet part of its own draft until Save split. Adding someone new is a saved change through the write path (`createPerson`), as before.

## Why

The root cause was two things at once: the only way to reach anyone past the first four was a dashed "+ Add" circle that read as "add a new person", and the Split sheet had a second, different way to do the same thing. A search field in plain view answers "where's everyone else?" without a tap to discover it, and one component means the two screens can't drift apart again.

- **One finding rule** (`findPeople` in `apps/web/src/lib/people.ts`, pure): names compared without case, accents or extra spaces, matched anywhere; a name where it starts a word ranks first, then the faces' order. No new ranking or guessing.
- **One "already yours" rule** (`nameTaken`): the write path's own check for a duplicate name, so the picker never offers an Add the write path would refuse.
- **Faces don't vanish under your thumb:** anyone ticked while the card is open keeps their face, even after you untick them.

## Worked example

Nine friends. Los Tacos No. 1 −$90.00 shows You, Alex (pre-ticked), Sam, Jordan, Riley and "See all 9". Type "chloe": Chloé Martin; tap her, and her face joins the row, ticked: **Split 3 ways · Next**. Type "Dana Fox": no one, so "Add "Dana Fox" as a new person"; tap it, and Dana is added and ticked: **Split 4 ways · Next**. Nothing counts until Confirm.
