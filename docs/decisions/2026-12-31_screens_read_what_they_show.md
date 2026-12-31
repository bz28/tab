# Each screen gets only what it shows (2026-12-31)

**Decided by:** the screen-views builder agent, for the orchestrator, Dec 31, 2026 (the product pass's Batch 6, and the drafts builder's note: every screen received your whole history and read it again after each change).

## Decision

Your whole history stays on the server. Each screen's view is worked out there, by the ledger, and the browser gets only what the screen shows.

- **One read per screen, by its key.** A page reads its screen on the server (`readScreen(key)`: Home and its period, Activity's filters and rows drawn, a row, To review, Categories, or only what every screen shows). Your state is read once per request (`readWhole`, shared by the layout and the page). After a change, the store reads the screen on screen again, by the same key, never more: a change on a row's screen reads that row's screen.
- **What a screen gets: a slice, the queue, its own numbers.** The rows it shows and what their numbers read (each of those rows, every row one step from it: the other side of a pair, a match to pick, the pending rows a posted one could be, a refund and its charge, linked payments and purchases, what came loose; and the refunds of all of those), with every label, settlement and mark on them; your people, categories, accounts and starting balances whole. To review's queue and drafts come with every screen (every screen counts them; each draft's rows are in the slice). Every sum over all your rows (Home's numbers, Activity's totals, months and count, Categories' counts, who to pre-tick on a card, whether Undo works on a change) is worked out on the server and sent as numbers.
- **Activity pages on the server.** The filters and the search run there; the first 150 rows come with the screen and the next 150 after the last row drawn (`moreActivity`); a jump to a month far down asks for the rows down to it. The Filters sheet's "Show N payments" is counted there (`activityCount`).
- **Drafts stay as they are.** The unsaved-answers queue model (#26, #31) is unchanged: a draft shows at once, goes to the server in order, and every read is laid under the writes still on their way. To review's cards plan the drafts on the screen's slice, exactly as on the whole state, because every row a draft can change is in it. The long lists money in picks from (every purchase, every charge) are read as saved when a money-in card is on screen (`moneyIn`; the Link sheet's come with it) and the drafts are laid on the few rows they touch (`withDrafted`), by the same one-row definition the server used for the rest (`purchaseLine`, `chargeLine`).
- **The ledger's open shares read one index.** `openOn`, `openSharesOf` and `personCard` took a scan per share (Home's "who owes you" alone took about 0.35 s at this size); they now read `indexLedger`, the index the sync-speed fix built, with the same answers (a random-case test compares them to the scans).
- **Pinned.** Lint refuses the ledger's whole-history sums in `components/` and `lib/tab/` (the browser holds a slice, so a sum there would be wrong). V1–V3: every row a screen holds reads as in the whole state, for every screen, and random sets of drafts planned on a slice give every list and every payback suggestion the whole state does. V4: at one year and at two, each screen gets about the same bytes.

## Why this and not something else

- **Compressing the whole history, or sending it once and patching it,** keeps every screen's cost growing with your history and puts the money math's sums in the browser twice. The cost is the shape of the read, not its encoding.
- **Patching the changed rows into the browser after a write** would have the browser re-add totals, balances and "$X left" on other rows a change touches, a second definition of the money math. Reading the screen again is one definition (the ledger's, on the server), and it costs what the screen shows. "Only what changed is refreshed" is the screen on screen, never the history.
- **A query per screen in the database** would fit later, past about 10,000 payments; the ledger's rules (pairs, refunds, links, To review) are worked out over your state today, and a second copy of them in SQL would break rule-by-rule agreement. Reading your state once per request on the server is about 0.2–0.35 s at 3,169 made-up rows.
- **What still grows with history:** "What did Sean pay you back for?" lists every purchase you've made, so `moneyIn` grows with it (about 0.9 MB at two years); it now arrives only when a money-in card is on screen, once per change, not with every screen. Searching that list on the server is the next step, with the card's own design (Batches 2 and 3 own the cards). To review also holds every share someone still owes on, which grows with what's owed, not with the history.

## Worked example

Made-up data at a real user's size (two years, 3,169 rows; every sixth purchase split with Alex, Sam or Jordan; 109 of their payments linked), measured on this build and on main, laptop, the same machine (medians of 5 loads; the machine was shared, so times are rough):

| Screen | Before: page (decoded / sent) | After: page (decoded / sent) | First paint before → after |
| --- | --- | --- | --- |
| Home | 2,921 KB / 262 KB | 207 KB / 25 KB | 1.0 s → 0.7 s |
| Activity | 3,233 KB / 273 KB | 613 KB / 47 KB | 1.3 s → 0.6 s |
| To review | 2,983 KB / 264 KB | 460 KB / 51 KB | 1.0 s → 0.4 s |
| A row | 2,905 KB / 260 KB | 184 KB / 21 KB | 0.7 s → 0.4 s |
| Categories | 3,007 KB / 262 KB | 288 KB / 23 KB | 0.8 s → 0.3 s |
| People | 2,905 KB / 260 KB | 185 KB / 21 KB | 1.0 s → 0.7 s |

A note saved on a row's screen: the read after it was 2,456 KB, now 102 KB (the row's screen). On this machine both take about 1.35 s from the save leaving to the read coming back, most of it the server reading your state; on a phone's network the old 2,456 KB alone takes seconds. The server's time for a page fell from 1.2–2.2 s to about 0.6 s. In bytes as React sends them (V4): your whole state is 2.39 MB at two years and 1.20 MB at one; each screen is 100–180 KB at both, To review 270 KB.
