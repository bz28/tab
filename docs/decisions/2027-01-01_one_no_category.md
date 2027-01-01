# No category means one list; To sort is the nudge's

**Decision** (final walk-through, finding 1; Jan 1, 2027)

- **No category** is every payment in the period whose your spend has no category, the ones from before your start date too (shown grey, as the bank labeled them). Home's No category line, Insights' No category line and Activity's No category filter (the Filters sheet's, and the one both lines open, `category=none`) are the same list, by one test: the row's your spend is in Home's UNCATEGORIZED group (`inGroups` in `lib/server/screens/activity.ts`, the test Home's category lines and Other list by). The old `groups=uncategorized` address still lists the same rows.
- **To sort** is what the nudge counts: No category's payments from your start date on (older ones are as the bank labeled them and never ask). It has its own name, its own chip in Activity (a view beside To review, Split and Not linked, and Filters' Status), an ⓘ in the word list, and the nudge says it: "To sort · 4 payments ($126.00) with no category yet → Sort" opens Activity's To sort.
- Per-payee rules ("file every Zelle to Greenpoint Mgmt as Rent") are a separate change.

**Why.** The walk-through's 2026 had No category $30,126.26 on Home and Insights, and a nudge of $2,476.09 whose list was also called "No category". Tapping the nudge and tapping the line opened two different lists under the same words, $27,650 apart; someone cleaning up their year from Activity's No category filter saw 4 rows and thought the rest was missing. The root was one word with two meanings. Giving the filter the line's meaning (and the nudge its own word) makes every "No category" the same number, and the nudge's list keeps its job: what's yours to sort.

**Worked example.** Tab starts Dec 1. Nov 22: a Zelle to a landlord, −$2,400.00, no category, as the bank labeled it. Dec 10: Cava −$24.00, no category. Home for Nov 1 – Dec 31: No category $2,424.00; Insights' No category line $2,424.00, 2 payments; Activity, No category: the same 2 payments, the Zelle grey. The nudge: "To sort · 1 payment ($24.00) with no category yet", which opens Activity's To sort on Cava alone.
