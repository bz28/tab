# Final walk-through fixes, part A: review, people, wording (2027-01-01)

**Decided by:** the builder of the walk-through fixes (part A), from the final walk-through report (findings 2, 4, 5 and 7) and Ben's standing decisions, 2027-01-01.

## Decision

- **One spelling per name, read once.** A row's name is read in one place (`readRowName`), for every screen and the review card alike. A merchant reads as Plaid's merchant name when it sends one (properly cased, stored as the row's merchant at sync), else the bank's own text, never re-cased: a merchant's capitals can be its name ("AMC", "CVS"). Only a person's name read from a Zelle or Venmo sender is title-cased (`personCased`: "SAM P PARK" is "Sam P Park"). Matching a name never depended on its case (`sameName`). (The orchestrator, 2027-01-01: title-casing every bank name, "AMC" → "Amc", was a regression; the review card used to do it to merchants, and no longer does.)
- **Who is this? shows your people before you type**, in the faces' one order (`useFaceOrder` on screen, `peopleInSplitOrder` on the server), above "Add as a new person". ↵ with nothing typed picks no one. The card's face is the sender's initial, muted, not the row's first letter.
- **Save from Home drops `?save=1` from the address without reading the screen again.** A router navigation read the screen on the server while the save ran, and that read, from before the save, landed after the save's own read-back and put the saved card back. "Keep reviewing · N left" is the queue's count (`queueCounts`), the same the To review tab shows.
- **A person's page answers "what do they still owe me?" first:** Open, then Paid back · N folded by month, one line per payment with its pieces (`personSections`); every share has a status (`shareStatus`).
- **An undo keeps the change's own words, in their order, untouched** ("Undid: Merged: Bars → Restaurants"), rather than swapping before and after under the original verb. That it undid a change is a flag of its own (`label_events.undid`), and what undoing it let go of is a column of its own (`let_go_words`), shown under the line ("Undoing it, Sam Park's $22.50 link came loose."). No words are ever read back out of others, so a category named "Undid: Kids" or "Kids — School" reads right too. Migration 0014 moves older undos and redos over by the history's own links (`undoes_id`), never by their words: each reads as the change at the start of its chain, is an undo when an odd number of steps from it, and what it let go of is split off exactly as the old undo wrote it (review rounds 1–7).
- **Income:** money in made Income with no category of its own goes where your bank's income words go (`fileAsIncome`), by either way it becomes Income; its screen offers no Link (`linkOffer`).
- **Archive defaults to the parent** (`archiveLandsIn`), on the sheet and in the write path.
- **Link a transaction lists Income last** (`MoneyIn.income`).
- **The sticky button bar paints its backdrop on `::before`**, fading in at the top, instead of a background on the sticky box itself: Chrome paints a stuck layer at part-pixels at 125% or 150% zoom, and a background on it draws a hairline along its edges.

## Why

Each was a second definition of one thing (two spellings of a name, two orders of faces, two counts after a save) or a screen answering a question the user didn't ask first. Fixing them where the one definition lives means every screen that reads it is right, including ones the walk-through didn't open.

## Worked example

"Zelle from SAM P PARK" +$60.00 arrives. To review's card reads "Sam P Park paid you · Zelle" with an S face, and Who is this? lists Morgan, Alex, Sam Park and Riley (the order the faces show) above "Add “Sam P Park” as a new person". Tap Sam Park, Next, Close, then Save on Home: "1 saved · Keep reviewing · 33 left", and the To review tab says 33. On Sam's page the Delta share reads "$117.06 open" under Open, and the $60.00 Zelle is one line under Paid back · December, "linked to Delta" under it.
