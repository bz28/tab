# Screens stay current on their own (2026-12-29)

**Decided by:** the first-real-data builder agent, from Ben's brief, 2026-12-29

## Decision

The app layout renders with a stamp of everything the screens show (rows and drops, history entries, each login's sync state). A small client piece asks `/api/plaid/status` for the stamp every 3 seconds while a bank's history is still coming in, every 10 seconds otherwise, and when you come back to the tab; only while the page is in view. When the stamp differs, it refreshes the app's server data (`router.refresh()`), which is read into the screens' store (since Dec 31 the page keeps one store and reads each render into it, so a To review draft on its way is never lost; [decision](2026-12-31_review_drafts.md)); it waits while one of your changes or drafts is on its way.

Each login keeps how far Plaid's first pull has got (`history_status`: pulling, recent, complete, from Plaid's `transactions_update_status`) and the error code its last sync stopped on. Accounts shows "Pulling your Chase history… 412 rows so far", "Up to date · 2,637 rows", or "The last sync didn't finish" with Retry; Home and Activity show a quiet banner while a first pull runs. "Not ready yet" is a normal state, never an error.

## Why

Plaid's first sync right after connecting usually has nothing yet; the rows come minutes later through a ping, after the page has rendered. Polling a cheap stamp is simpler than a push channel and covers every way data changes (pings, the daily sync, another tab).

## Worked example

Ben connects Chase at 11:19. The swap returns with no rows; Home shows "Pulling your Chase history…". Ten seconds later Plaid pings, the sync writes 2,637 rows, the stamp changes, and Home shows his month with no reload.
