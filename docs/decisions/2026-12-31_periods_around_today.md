# Switching a period keeps you around today (2026-12-31)

**Decided by:** the periods PR's builder, from Ben's report on Dec 31, 2026 ("there are payments older than this week in the week section").

## Decision

On Home, switching the kind of period (Week, Month, Quarter, Year) lands on the period of that kind around **the day in view closest to today** (`dayNearest` in `lib/tab/period.ts`): today while the period in view holds it, else its last day (a period gone by) or its first (one to come). `switchPeriod(period, kind, today)` is the one place that decides it. Custom keeps its days.

## Why

The root cause was where a switch anchored: on the first day of the period in view. Home opens on this month, so tapping Week showed the week holding the 1st, the month's first week, under a label that looked like a week, with payments weeks older than this one. The same anchor sent Month from this quarter to its first month and Month from this year to January. Dates themselves were right everywhere (a row's day is its purchase day in New York, `purchaseDate`; today is New York's, read on the server), so the fix belongs in the one function that picks the anchor, not in the lists or the labels. Anchoring on today, clamped into the days in view, keeps "switching kind keeps the days in view" true while landing where you are.

What else the same cause reached: every caller of `switchPeriod`. Home's period links are the only one on main; Insights (being built) switches a week, quarter or custom range to a month the same way and must pass today.

A second way to see older payments under a new period, found in the same audit: Activity kept the last list drawn while the list for new dates came from the server, under a header already naming the new dates (and its totals line still showed the last list's amounts). Now everything drawn from a list (its rows, count, days and totals) comes only from the list for the filters the header names (`current` in `activity-screen.tsx`); until it's here the list shows a loading state and the totals "…". If it can't be read (offline, a server error), the store remembers which screen failed (`getScreenFailed`) and asking for it again reads it again, so Activity says "Couldn't load these payments" with **Try again** rather than loading for good. Only a search being typed keeps the last list, dimmed, so rows don't blink out at every key.

## Worked example

Thu, Dec 31, 2026, 9pm in New York (2am Jan 1 in UTC). Home shows December 2026. Before: Week → Nov 29 – Dec 5, with Alex's Dec 2 tacos in it. Now: Week → Dec 27, 2026 – Jan 2, 2027, with only that week's payments; Month → December; Quarter → Oct – Dec 2026, then Month → December again. From November, Week is Nov 29 – Dec 5 (November's last week). On Activity, tapping This week from Last week shows "This week · Finding…" over a loading list for the moment the server takes, then this week's payments: never last week's under the new name.
