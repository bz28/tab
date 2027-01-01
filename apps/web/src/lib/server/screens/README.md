# lib/server/screens: each screen's view, worked out on the server

Your whole history stays on the server. Each screen gets only what it shows: the rows on it and what their numbers read (a slice of your state), To review's queue and drafts (every screen counts them), and its own numbers, worked out here by the ledger over everything (`screenOf`). A change reads the screen on screen again, by its key, never the whole history. Why: at a real user's size (3,169 made-up rows over two years) every screen used to get about 3 MB and read it again after each change ([decision](../../../../../../docs/decisions/2026-12-31_screens_read_what_they_show.md)).

```mermaid
flowchart LR
  P["a page (Screen)<br/>or the store after a change"] -->|"readScreen(key)"| R["read.ts<br/>readWhole: your state, once per request"]
  R --> S["screens.ts: screenOf(key)"]
  S --> H["home.ts: homeView"]
  S --> I["insights.ts: insightsView"]
  S --> A["activity.ts: activityPage, filterRows"]
  S --> Sl["lib/labels/slice.ts<br/>sliceRows · sliceOf"]
  S -->|"TabView: the slice, the queue, the screen's numbers"| B["the browser"]
```

| File | What it does |
| --- | --- |
| `read.ts` | `readWhole`: the stamp of what's changed, then your whole state (`readTab`), once per request (React's `cache`), shared by the layout and the page; `readScreen(userId, key)`; `parseKey`, `parsePlace`: a key or a place from the browser, checked for shape |
| `screens.ts` | `screenOf(read, key, today)`: the view for Home, Activity, a row, To review (the card asked for, and every row someone still owes on, which a money-in card offers), Categories (`categoryUse`, rows per category) or only what every screen shows; `activityMore`: Activity's next page; `moneyInLists`: every purchase and charge, as saved, for a money-in card |
| `home.ts` | `homeView`: Home's numbers for a period (totals, the category bar, owed to you and who owes it, "$X left", what needs a category, recent rows) |
| `insights.ts` | `insightsView`: Insights' numbers for a month or a year (your spend against the period before, each category's, the year's months and their average, the top places) and one category opened (a subcategory too: its months, subcategories, places); every number the ledger's `yourSpendBy` / `totals`, no payments sent |
| `activity.ts` | `filterRows`: Activity's filters over every row; `activityPage`: the first rows (or the next, after a place), how many match, their days, what they add up to, each month's count and total |

The slice (`lib/labels/slice.ts`): the seeds, every row one step from them (the other side of a pair, a match to pick, pending rows a posted one could be, a refund and its charge, linked payments and purchases, what came loose) and their refunds, with every label, settlement and mark on any of them; people, categories, accounts and starting balances whole. To review's drafts plan on it as on the whole state (each draft's rows are seeds), and the long lists money in picks from are read as saved and the drafts laid on the few rows they touch (`lib/labels/lists.ts`, `withDrafted`).

Tests: Y5–Y7 in `insights.test.ts` (every number on Insights opens exactly the payments that add up to it, through Activity's own read), T7 in `periods.test.ts` (every period Home and Activity offer from today lists every payment inside it, by its purchase day in New York, and none outside, and Home's numbers add up exactly those, at random clocks and at the edges of a day, week, month, year and the clocks changing), V1–V3 in `slice.test.ts` (every row a screen holds reads as in the whole state, for every screen; drafts planned on a slice give every list and every payback suggestion the whole state does, random draft sets), V4 in `screen-size.test.ts` (at one year and two, each screen gets about the same bytes, a small part of the whole), I1 for `readScreen`, `moreActivity`, `activityCount`, `moneyIn` and `history` in `../labels/actions.test.ts`.
