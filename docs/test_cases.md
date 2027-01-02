# Test cases

Everything runs on one made-up December (Chase Checking, Chase Sapphire card, Venmo; friends Alex, Sam, Jordan), loaded into Plaid's free fake bank.

**How these map to code.** Each automated test is named with its case ID first, for example `test("C3 one payment covers several purchases", ...)`. So every line here maps to the code that proves it. To find the test for a case, search the repo for its ID (for example `C3 `).

**Expected owner.** The build plan does not assign cases to PRs one by one. Reading its build list, the sections are expected to land roughly like this; the PR description is the final word on which cases a PR owns.

| Section | Expected PR(s) |
| --- | --- |
| A. Money math | PR 3 (money math) |
| B. People in a split | PR 3 (money math) |
| C. Linking money in | PR 3 (math), PR 4 (labels and history), PR 9 (Split and Link screens) |
| D. Same money twice | PR 6 (transfer pairing) |
| E. Sync, pending and tips | PR 5 (Plaid sync) |
| F. Connecting accounts | PR 5 (Plaid sync); F1 is checked first, in PR 5 |
| G. Types, categories, review, history | PR 4 (labels and history), PR 8 (Activity, review, transaction, categories) |
| H. Totals and dates | PR 3 (money math), PR 10 (People and Home) |
| I. Privacy | PR 1 (secret scanning, I4), PR 2 (database and sign-in) |
| J. Screens, clicked end to end | PRs 7 to 11 (screens track) |
| K. Deploying | Deploy prep (Vercel, Neon, Plaid production) |
| N. People, and what money in paid for | feat/people |
| P. Editing a row, categories and Home | feat/editing |
| S. Finding anyone to split with, and who sent a payment | feat/people-picker (S1–S8), feat/sender-names (S9–S14), feat/payback-drafts (S15–S18) |
| T. Finding things in Activity | feat/activity-find (T1–T6), fix/periods (T7), fix/accuracy-settlements (T8), feat/ux3-activity-size (T9–T18) |
| V. Each screen gets only what it shows | perf/screen-views |
| Y. Insights | feat/insights |

**A. Money math**

| # | Case | Expected |
| --- | --- | --- |
| A1 | Split $100 evenly among 3 | $33.34 / $33.33 / $33.33, adding to exactly $100 |
| A2 | A custom split adding to $190 on a $200 charge | Can't save; the $10 gap is shown |
| A3 | A row you never touched | 100% yours, in the bank's category |
| A4 | "Not mine": $50 for Alex | Your share $0; Alex owes $50 |
| A5 | 10,000 random splits, links and removals | Shares always add up, links never exceed a payment, your spend + paid for others = total paid, owed to you = paid for others − paid back (linked or cash) |

**B. People in a split**

| # | Case | Expected |
| --- | --- | --- |
| B1 | Remove Jordan from a 4-way $200 | $66.67 / $66.67 / $66.66 |
| B2 | Custom (you $100, Alex $60, Sam $40); remove Sam | You $120, Alex $80 (his $40 spread evenly) |
| B3 | Remove Jordan after his payback was linked | His payment comes loose and is flagged; no total changes on its own |
| B4 | Add a 4th person to an even split | Re-split 4 ways, to the cent |
| B5 | Remove everyone but you | Becomes "just me" |
| B6 | Split $200 with Alex and Sam, custom amounts that leave a $30 gap, Save tapped before the preview is back | Nothing is called wrong before you tap Save (the gap is quiet help); Save is never greyed out, calls out what's missing, saves nothing until it adds up; an untouched split waits for its preview, holds still, then saves (an unreviewed row counts as reviewed) |
| B7 | Split $200.00 evenly three ways | "$200.00 doesn't split into three evenly, so Sam's share is a cent less"; nothing said for an even split, or amounts more than a cent apart |

**C. Linking money in**

| # | Case | Expected |
| --- | --- | --- |
| C1 | Tickets: you $60, Alex $70, Sam $70; Alex pays Dec 4, Sam pays Jan 2 | December spend $60, January $0; Sam owes until Jan 2 |
| C2 | +$110 linked as Alex $50 + Sam $60 | Both settled |
| C3 | +$150 covers tickets (Alex $50, Sam $60) and dinner (Alex $40) | All three settled |
| C4 | Alex pays $40 of $70 | Owes $30 |
| C5 | +$160 in, only $150 owed | $150 linked; "$10 left" stays on the payment, ready to link later or set to Income |
| C6 | Pick $160 of shares for a +$150 payment | Save waits: "$10 over" |
| C7 | Payback arrives while the charge is still pending | Links fine; the link survives the charge posting |
| C8 | Alex's one payment covers his share and Sam's | Both settled; the share it covered for Sam doesn't count as extra credit for Alex |
| C9 | Unlink | Balances return exactly |
| C10 | Link +$120 to Alex as a person | Applied to his oldest open shares first; you can see each piece |
| C11 | Link a Chase Zelle or deposit (not Venmo) | Works the same as a Venmo |
| C12 | Mark Sam's share "Paid in cash" | Settled; no row; history says cash |
| C13 | "On me" for Alex's $20 | Alex settled; your spend +$20 in that category |
| C14 | A Venmo you received is "not a payback" | Becomes Income (a Gift category if you like); never touches balances |
| C15 | Alex sends $100 for his and Sam's shares ($66.67 + $66.66) | Filled in tick order: Alex $66.67, Sam $33.33. You can edit either; Sam still owes $33.33 |
| C16 | A payment with $10 left | "$10 left" badge, found by the filter; setting the rest to income moves only that $10 |
| C17 | Alex's $150 Venmo linked closes his balance; another time, cash closes it | All square with Alex, $80.00 counting down to $0.00 once, and what the payment covered; when cash (or on me) was the last settlement made, the plain card |
| C18 | A Zelle the bank calls "Transfer in", made Income (by its type, or "Make it Income and remove …"); its row screen | It goes where your bank's income goes (Income), never No category; a category it already had stays; its screen offers no Link ("Linked to · Nothing linked yet" is gone) |

**D. Same money twice**

| # | Case | Expected |
| --- | --- | --- |
| D1 | Venmo −$32 "from Chase" + Chase "VENMO PAYMENT −$32" | Paired; counted once |
| D2 | Venmo transfer to Chase + the Chase deposit | Paired (between my accounts); not income |
| D3 | Card payment from checking | Paired; not spend |
| D4 | Two $32 Venmos the same weekend | Not paired; you pick |
| D5 | The bank row arrives a day after the Venmo row | Pairs when it arrives |
| D6 | Same amount, 5 days apart | Not paired |
| D7 | Unpair by hand | Both count by type; history notes it |
| D8 | Venmo paid from your Venmo balance | Counts as spend; no bank row expected |
| D9 | A card's "Payment Thank You" +$300 the day of two $300 Zelles to people and a $300 payment to another card ("ending in 8811") | No match, no tie: only a checking row that pays this card (its words or the bank's credit card payment category, its last four if named) can be it; a Zelle or Venmo never is. A pair the older rule made that this one doesn't allow comes apart at the next sync |
| D10 | Venmo as Plaid sends it: a depository / checking account under Plaid's Venmo institution, its rows naming no account; bank-funded payments, transfers to the bank, and payments from the Venmo balance | Tab knows it's Venmo by its institution (as Accounts does): each bank-funded payment counts once (the Venmo row), each transfer to the bank is a Transfer on both sides and not money to sort, balance-paid ones still count. Rows already there before pair at the next sync |
| D11 | $1,000.00 from Chase Checking to Citi Checking, both filed by the bank as account transfers; another time an ATM withdrawal and a check deposited; another time two $1,000.00 arrivals; another time a Zelle out and a Zelle in | Paired, a Transfer on both sides: no spend, nothing to link, not in To review; checking to savings the same. Two arrivals are a tie you pick. An ATM withdrawal or a check deposit never pairs. A Zelle (or Venmo, Cash App, PayPal) never pairs by this rule |
| D12 | The bank drops one side of a pair, or drops it and sends it again under a new id | The pair comes apart at that sync (who: sync, with history), whoever made it: the live side counts once on its own, or pairs with the re-sent row (a tie if two could be it). Nothing is kept apart, so a dropped row that posts later pairs again. A pair you made by hand on a pending row the bank drops stays and moves to its posted row |
| D13 | The Chase side of a Venmo (or the checking side of a card payment) is still pending | Paired while pending when it's the only match, so it counts once the whole time; the pair moves to the posted row; two possible matches are a tie |
| D15 | A pair you made by hand on a pending row the bank drops never posts (Jordan's $21.00 Venmo and Chase's pending VENMO PAYMENT) | It waits 7 days from the drop, asking nothing; then the side still here asks "Still the same money?" in To review and on its screen, saying the pending side never went through. When the dropped side is the one that counted (a pending Venmo split with Alex, Chase hidden), the sync that sees the drop turns the pair around: the Chase row counts with the Venmo's type and split, and Total paid, your spend and Owed to you don't move. Keep paired: the question goes (history, Undo); if it posts later, the pair moves to it, nothing counted twice. Not the same money: unpaired (history, Undo), each counts on its own, nothing kept apart. A row that posts in the week never asks. A posted row it uniquely matches (the pending rule) is carried and the pair moves to it: counted once (Total paid $82.00, your spend $41.00, Alex owes $41.00), turned or not. One it could be among others is the pending pick (E4): while it asks, both count and both are marked "counts twice", and the week's card waits; picking it counts it once. An unrelated $15.00 payment is never asked about |
| D14 | A paired row comes back at another amount (Chase posts the $32.00 Venmo's bank side at $34.00) | Still paired, counted once; To review and the row ask "Still the same money?" with both amounts. Keep paired: the question goes (history, Undo) until either amount changes again; kept at amounts you didn't see is refused. Not the same money: each counts on its own, kept apart. Same amounts never ask |

**E. Sync, pending and tips**

| # | Case | Expected |
| --- | --- | --- |
| E1 | Sync twice | Nothing changes |
| E2 | Pending $40 posts as $48; the bank names the pending row | Labels carry over; even split re-splits |
| E3 | Same, but the bank doesn't name it | The rule finds the one match; labels carry over |
| E4 | Same, but two rows could match | You pick |
| E5 | Custom split, tip added | Tip spread in proportion, flagged for you to confirm |
| E6 | The bank drops a pending charge | Row marked removed; its links are flagged on the payment still here (E14) |
| E7 | The bank renames a merchant or changes its category | Your labels stay; the bank's version is kept underneath |
| E8 | First connect: 2 years of rows over many pages | Every row exactly once |
| E9 | Plaid says your login expired | Reconnect shown; nothing lost; the sync after you sign in again clears it (L8) |
| E10 | Plaid's signs | Money out is always negative in Tab |
| E11 | The daily sync at a real user's size: about 3,150 rows on 6 accounts and 2 logins, and a year of Venmo (200+ pairs) to pair at once | Well under 10 seconds; the same number of database round trips at one year of history as at two, however many pairs it makes; one history entry per pair; checking the ledger reads its rows a few times over, never once per row |
| E12 | The sync's changes in bulk (pairs made and taken apart, labels moving to a new version) | The same entries, patches and end state as making them one at a time, each with its own time; one that would break a rule is refused on its own and the rest go through |
| E13 | One login fails or Plaid doesn't answer during the daily sync | The other logins still sync; the failed one keeps its error (Accounts shows it, L7); logins waiting on a sign-in or that can't sync again aren't tried (L8, L9); the run answers 500 with what each login did; a Plaid call stops after 30 seconds |
| E14 | The bank drops a row a payback goes through: a pending $60 dinner Sam's $30 Zelle pays (it never posts), or the Zelle (reversed) | The payback counts nowhere, on every screen: Sam owes $0 (not "You owe Sam $30.00") and the Zelle is $30 not linked yet, or Sam owes $30 again; flagged on the side still here and on Sam's page, with Relink it and It's handled (takes it off, no number moves); if the dinner posts under a new id, the link moves there and counts again |
| E15 | The dropped dinner posts after you linked the Zelle to something else | Your newer link stands; the old one comes loose |

**F. Connecting accounts**

| # | Case | Expected |
|---|---|---|
| F1 | Look up Venmo in Plaid's list of supported institutions (checked first, in PR 5) | Venmo is listed with transactions. If not, I stop and tell you before building further |
| F2 | Connect through Plaid's window | The key Plaid hands back is swapped on the server and stored encrypted; the browser never sees it |
| F3 | A fake "new data" ping that didn't come from Plaid | Ignored; only pings signed by Plaid start a sync |
| F4 | Disconnect an account | Plaid access is revoked; its history stays, or is deleted if you choose; it works even with Plaid down or a token Tab can't read (L10) |
| F5 | A $1.75 Venmo instant transfer fee | Its own row, under Fees |

**G. Types, categories, review, history**

| # | Case | Expected |
| --- | --- | --- |
| G1 | Change a row's type to Transfer | Leaves every total |
| G2 | +$40 refund on a $100 charge split 50/50 | Each share drops to $30 |
| G3 | Rename a category | Every row shows the new name |
| G4 | Merge Entertainment into Concerts | Rows move; history notes the merge |
| G5 | Archive a category | Stays on old rows; gone from the picker; a parent goes with the ones under it (P23) |
| G6 | Map the bank's "Entertainment" to your Concerts | Future rows arrive as Concerts |
| G7 | New rows sync in | All in To review, labeled "just me" with the bank's category |
| G8 | Just me on a row that's already just yours | Leaves To review; totals unchanged |
| G9 | Paired transfers | Skip To review; in Activity's All, tagged with where the money counts ("counted in Venmo"; "same money" when both are transfers) and out of every total |
| G10 | Rows before your start date (7 days before you first connect) | Not in To review, ties included (a tie waits on its row), shown grey with a note naming the date, still editable |
| G11 | Edit a pre-Tab row to a split | Counts as reviewed; that month's totals update |
| G15 | An untouched row | Money out exactly as before (Spending; a Transfer for your own money moving; a Venmo or Zelle to a friend Spending) on any date. Money in by one table on any date: paychecks and casino winnings Income; card payments, loan credits, cash advances Transfers; merchant credits Refunds. Money in that could be a person (TRANSFER_IN, any Venmo, INCOME from Zelle or Venmo by name, unknown or no words) is a Payback from the start date on, and before it quiet (Income for INCOME, else a Transfer), grey, not in To review |
| G16 | Two years of history, with old Venmos and Zelles in | "Not linked yet", "$X left" and Activity's Not linked count only rows from the start date on; a period reaching before it asks a category only of rows from it on (and old rows you labeled) |
| G17 | Edit an old row (label, split, link) | It behaves like any other row: label it a Payback and its "$X left" counts; link it and it's a Payback |
| G18 | A month (or two years shaped like real history) before your start date | Totals are the bank's: money out counts as before, only merchant credits lower spend, income as the bank says; card payments, loan credits and cash advances count nowhere; later months unchanged |
| G19 | Pick a payment for a share | Old money in that could be a person is still offered, to link by hand (and its Link sheet opens), while it keeps its quiet type: after a category, an unpair, or a Transfer you pick too; an old refund, card payment, loan credit or cash advance isn't |
| G20 | From your start date on: a car-loan credit, cash advance, paycheck, winnings, merchant refund; a Zelle in, a Venmo filed as INCOME, a Zelle filed as INCOME | The first five keep their type and don't ask (not in To review, not "$X left"); the last three are Paybacks in To review |
| G21 | Undo a split after its share was paid back (linked, paid in cash, on me), or a new person after their starting balance was paid | The split goes and what the share no longer holds comes loose, flagged to relink (as Just me does); Undo of that Undo puts both back. The new person: refused, in words ("Morgan Reyes's $40.00 starting balance is paid back: unlink it first"), nothing written, the same words in History where Undo would be |
| G22 | Merge a category with rows as the bank labeled them | They move and stay as is, with the bank's type; nothing of yours is written on them; Undo moves them back |
| G23 | Merge Bars into Restaurants, then Undo; undo the undo; undo a split a payback was linked to; a note you typed | "Undid: Merged: Bars → Restaurants" (the change's own words, in their order), never "Merged: Restaurants → Bars"; undoing it again reads "Merged: Bars → Restaurants"; what an undo let go of is its own, said under it ("Undoing it, Sam Park's $22.50 link came loose."), kept apart from the change's words and never carried into the next undo; a change's own words, a category's name included ("Undid: Kids", "Kids — School"), are never cut or read back: undid is a flag of its own |
| G14 | Connect on Dec 8 | Start date Dec 1: Dec 1–7 rows go through To review like new ones, with a one-time note saying why; older rows as the bank labeled them; someone who connected before the rule moves to it, keeping what they labeled |
| G12 | Starting balance "Alex owes $40" | Shows on Alex; links can settle it |
| G13 | Any change | History shows who, when, before and after; undo restores it exactly |

**H. Totals and dates**

| # | Case | Expected |
| --- | --- | --- |
| H1 | Each month, all accounts together | Total paid = every purchase on your bank, card and Venmo, minus refunds, leaving out transfers between your accounts |
| H2 | Look at December after Sam paid in January | Owed to you shows today's $0, not December's $70 |
| H3 | Alex's person card | Paid for Alex − paid back = owes you, all time; On me shown separately and counted in your spend |
| H4 | 11:30pm Dec 31 charge, posted Jan 2 | Counts in December (New York time) |
| H5 | A custom date range | Equals its months added up |
| H6 | December with 4 payments with no category ($126.00) | "To sort · 4 payments ($126.00) with no category yet → Sort" opens Activity's To sort on exactly those (a friend's share on you counts); a period reaching before your start date asks only about rows from it on |
| H7 | Someone owes you, and you owe Sam (a $20 store refund with no charge picked, split with him) | Home's Owed to you is the net, People's total, over a list that adds up to it: Sam's line reads "You owe Sam" with what you owe him |
| H8 | 2026 on Home, which reaches before your start date, with old rows in No category | Home's No category line, Insights' No category line and Activity's No category filter (from Filters, or opened from either line) list the same payments and the same your spend, the old ones grey, as the bank labeled them; To sort is those less the old ones, and is what the nudge counts ([decision](decisions/2027-01-01_one_no_category.md)) |
| H9 | Home on Thu, Dec 31, 2026: this and last week, month and year; October; a quarter | "This week", "Last week", "This month", "Last month", "This year", "Last year", as Activity's date chips name them, with the dates under it ("December 2026"); October and a quarter by their dates alone |

**I. Privacy** (the repo is public)

| # | Case | Expected |
| --- | --- | --- |
| I1 | A second fake user reads the first user's data | Nothing, through the app or the database |
| I2 | Search replies, logs and the browser for the Plaid key | Never found |
| I3 | Search the logs for account numbers | None |
| I4 | Commit a fake secret | CI blocks it |
| I5 | Call every API route signed out | All refused |
| I6 | Screen tests' fixed "today" (`TAB_E2E_NOW`) set on a deployed server | Ignored: on Vercel (any `VERCEL_ENV`) or without `TAB_E2E=1`, every screen reads the real clock |

**J. Screens, clicked end to end**

| # | Flow |
| --- | --- |
| J1 | Sign in with a simulated Face ID |
| J2 | Connect the fake bank through Plaid's real window |
| J3 | Clear To review, one card at a time (ties and pending picks are cards too) |
| J4 | Split, remove Jordan, relink his payment |
| J5 | Link $150 from Alex to two purchases, then change one amount by hand |
| J6 | Pick between two possible transfer matches |
| J7 | Every number on People and Home matches what's behind it when tapped |
| J8 | Every screen at phone size |
| J9 | A money-in card's Something else asks what it paid back for in the card, nothing picked, and goes back to the sender's shares; the keys on a laptop (M6) |
| J10 | Split, Link and a share open as a sheet over the screen you came from (bottom on a phone, side panel on a laptop) and close back to it |
| J11 | A friend's card asks for what they owe on Venmo, prefilled; Home's faces open each card |
| J12 | Home's Owed to you: a row per friend, most first: what it's for, the exact amount, Remind with the card's own note (only with a saved Venmo username, yours only), the oldest open share |
| J13 | Nothing connected, or an account with no payments: Home and Activity say what will show up and open Plaid right there; with an account but no payments, Activity points to Accounts instead |

**K. Deploying** (Vercel, Neon, Plaid production; [deploy.md](deploy.md))

| # | Case | Expected |
| --- | --- | --- |
| K1 | A production build, then a preview build | Only production builds at all (a preview build is skipped); production migrates before `next build`, through Neon's direct URL; a preview never migrates; production with no database fails the build |
| K2 | Vercel Cron's daily call, and a call without the secret | GET with exactly `Bearer <CRON_SECRET>` runs the sync; anything else is refused and syncs nothing |
| K3 | Connect Chase (an OAuth bank), which sends you back to Tab | Plaid's window reopens with the same one-time token and finishes; back with nothing saved, or for an account that's gone, Tab says so and opens nothing |
| K4 | Behind a proxy that rewrites Origin | Only origins listed in `AUTH_TRUSTED_ORIGINS` are trusted besides AUTH_URL; a malformed entry makes every signed-in page and API call fail (Better Auth is built on first use) |
| K5 | Neon's connection strings and owner role | A URL ending in `channel_binding=require` connects; the owner bypasses RLS, yet user work as `tab_app` still sees only its own rows (I1) |

**L. First real data** (Ben's Chase in production, Dec 29)

| # | Case | Expected |
| --- | --- | --- |
| L1 | Rows arrive after the screen loaded (Plaid's ping, the daily sync, another tab) | Home, Activity and every screen show them with no reload |
| L2 | Connect a bank whose history isn't ready yet | Accounts: "Pulling your Chase history…", rows so far, then "Up to date · N payments" and the last sync; Home and Activity: a quiet banner meanwhile; a failed sync says so with Retry (yours only) |
| L3 | A new user, and one who signed up before | Tab's starting categories, nested, with Plaid's mapped to them (finer where it splits better: coffee → Coffee); once, as the sync, in history, undoable; never over your mappings, labels or categories |
| L4 | Untouched card payment, move to savings, Zelle to a friend, car loan | Transfer, Transfer, Spending, Spending in Loan payments; your own label always wins |
| L5 | A month shaped like real Chase data | Home's spend counts each dollar once (card payments and savings out), To review holds exactly the rows from your start date that need you |
| L7 | A sync fails for a while (Plaid's 5xx, a timeout, the network, a failed save) | The login says "Couldn't sync" (once, over its accounts), why in words (never the code) and when it last tried, with Retry; the same after a reload; Home and Activity say so with a way to Accounts; it stays until a sync works, which clears it everywhere; the daily sync tries it again |
| L8 | The bank needs your sign-in (ITEM_LOGIN_REQUIRED, a locked login…) | "Sign in again to keep syncing" with Reconnect (Plaid's window for that login); Home says so; the daily sync leaves it alone; the sync after you sign in clears it |
| L9 | A login that can't sync again (Tab can't read its saved token; Plaid no longer has the login) | "Can't sync any more", why in words, with Disconnect; no Retry, no Sync now for it, never "try again"; Reconnect's window isn't offered and says why if asked; the daily sync leaves it alone |
| L10 | Disconnect with Plaid down, or with a token Tab can't read | It works: the login's token goes, the login is No longer syncing, its history kept or deleted as you chose; never an error about Plaid; with Plaid down the revoke is owed (the token kept encrypted, owner only) and the daily sync gives it up at Plaid once it answers, also for a refused second connection (F2); an unreadable token owes nothing; the sheet says what happens to its payments before you confirm |
| L11 | How fresh a login looks | "Up to date" only when a sync worked in the last 25 hours, else "Last synced Dec 8"; "Checking now…" while a sync runs (one that started over 5 minutes ago is ignored); pulling while Plaid's first pull runs |
| L12 | Every sync error code | Sorted once, in one place, into temporary (Tab tries again), needs you (Reconnect) or permanent (Disconnect); a code Tab hasn't met is temporary; the words say what to do and never show the code |
| L13 | Accounts with two logins (Chase: Checking and Sapphire; Venmo) | Each login once, under its bank's name, in the order connected: one state, one why, one action (Retry, Reconnect or Disconnect) for the login, and under it each account with its payments; disconnecting or deleting history is the login's, naming its accounts |
| L14 | Sync now's words | Made from each login's state right after the sync, the state its row shows: "Up to date: nothing new yet." only when every login asked is up to date; a login still pulling says "Still pulling Chase's history."; one that didn't sync, needs a sign-in or can't sync says so by its bank's name; asked within the minute, "try again in N seconds" |

**M. To review, card by card** ([decision](decisions/2026-12-30_review_cards.md))

| # | Case | Expected |
| --- | --- | --- |
| M1 | Who a money-out card suggests | Pre-ticked only with 2+ other rows of this same merchant split with them, more than half of the answered rows there, and it says how many of how many (W4); the rest by how often, then how recently; dropped rows, money in and $0 shares don't count; the same ledger always suggests the same |
| M2 | Who a money-in card asks about | The sender only by exact name (case and spaces aside), read by N1's rule; when they owe you, their open shares newest first, none ticked (nothing by date or amount); a fill of what you tick goes as far as the payment, named by purchase and person ("Alex's share of Los Tacos No. 1"), the rest "$X left · stays on the payment to link later"; otherwise "What did they pay you back for?" (N2); two people with that name: it asks, never guesses; a fill never links more than the payment or a share |
| M3 | The queue | Oldest first; every card left is in it (to do, drafted, look again) until it's confirmed; Next goes to the next card still waiting, going round once, so a skipped card comes round again; Back goes to the card before; once every card is drafted, the summary; Close and coming back (or another device) starts at the first card still waiting |
| M4 | Home's review bar | "N to review", the queue's own count, about how long what's waiting takes and how many look like splits (M1's rule); with answers not saved yet, "D not saved yet · T to do" (together, the same count) with Save and Resume (U1); Start or Resume (or R) opens the queue; hidden at 0 |
| M5 | Start → split with a pre-tick → category → money in linked → Back → jump → summary → confirm part → another device → confirm the rest, at phone and laptop size | Nothing counts before Confirm; amounts must add up to the row; a money-in card sees the shares a drafted split makes; the confirmed cards leave, the rest stay drafted and show on the other device |
| M6 | The keys on a laptop | ↵ on Back to card goes back; 1–9 toggle people, ↵ next (drafts), M just me, N not mine (not a payback), T transfer, ← back, → skip, Esc close; R on Home starts; the queue on the left opens any card |
| M7 | A card while its draft is on its way to the server | The next card shows at once (a draft counts nowhere, so nothing waits on it), and it's worked out with that draft on top; drafts go to the server in order; one the server refuses comes back as it was, with why |
| M8 | Sync now on Accounts | Pulls what Plaid has for each login now (/transactions/sync, never the billed /transactions/refresh); each login says "Checking now…"; once a minute per login (claimed in one update, two at once start one sync); someone else's login is "not here" |

**R. To review drafts** ([decision](decisions/2026-12-31_review_drafts.md))

| # | Case | Expected |
| --- | --- | --- |
| R1 | Answer a card | A draft, saved on the server per row: no total, balance, To review or history changes; it reads back on any device; only your own rows, only while To review holds the row (or it already has a draft), only an answer about that row |
| R2 | A drafted row changes underneath | Never adjusted: labels saved elsewhere, or the bank's new amount ("changed from $34.00 to $36.00"), ask you to look again and wait out of Confirm until Next; a dropped, paired or already-answered row drops it; a draft follows its row to the bank's next version |
| R3 | Confirm | The drafts you keep through the one write path in one transaction, one history entry per card (its answer and category together), in order (matches, spending, money in); the same end as one change at a time |
| R4 | Confirm part | Only the ticked drafts are written; the rest stay drafted; a payback that needs a drafted split you left out is held back, saying so |
| R5 | A payback on a share only a drafted split makes | Offered on its card; Confirm writes the split first; the summary's "what changes" is worked out exactly as Confirm will |
| R6 | A drafted payback's share was paid since | Confirm refuses it by name and it stays drafted; the rest confirm |
| R7 | The summary | Every draft by what it does (splits, just you, paybacks, income and transfers, matches, categories) with what it changes in your spend and what each person owes |
| R8 | One count | The header, Home's bar and the laptop's To review badge show the same number of cards left (Home's as "not saved yet" plus "to do" while answers wait) |
| R9 | The laptop's queue | Every card left, in order, each one a button; drafted cards say what they'll do; a confirmed card folds away (at once with reduced motion); on a phone the counter opens it as a sheet |
| R10 | Category on every card | A fixed full-width row under the amount, on spending and money in; part of the draft |
| R11 | A tie, a pending pick, a refund | The main button is never disabled ("Pick one, or tap Neither."); Tab's words; a pending pick shows the split it brings at the posted amount; Refund on a money-in card is the Refund sheet's own list of charges, and a pick there is a draft; the money-in card's views (open shares, paid back for, refund) every way through: each keeps its answer, Back returns to the view it came from, and Enter drafts only the view on screen's answer; Enter or the main button right after a tick or a face, even before the next frame, answers with that tick (every card, and the Link sheet's Save) |
| R12 | Activity | "All payments · N · Nov 20 – Jan 2", "N payments" (never rows); Filters labeled, each active filter a chip that takes it off, and the count leaves out a Home link's period; search finds rows by the people with shares; All lists paired halves tagged with where the money counts; the "pick what it matches" card only on the whole list |
| R13 | `pnpm demo` / `seed:december` on a signed-up account | Loads: December reuses your categories by name and never maps over your mappings |
| R14 | Activity's dates in the address: backwards (Dec 20 to Dec 5), or a day that doesn't exist (Feb 31) | Read as Home reads them: Dec 5 – Dec 20; a day that doesn't exist is no day |

**U. Answers not saved yet, wherever you look** ([decision](decisions/2026-12-31_unsaved_answers.md))

| # | Case | Expected |
| --- | --- | --- |
| U1 | Answer a card, then go anywhere | Every screen but To review shows "N answers not saved yet · Save" (above the tabs on a phone, never behind them; at the top on a laptop); Home's bar leads with "N not saved yet · M to do" with Save and Resume instead; the laptop sidebar says "N not saved" under To review; Close lands on Home; the count is the queue's answered cards (looks again included), never cards to do |
| U2 | The payment's own screen | "You answered: split 2 with Sam (you $15.00 · Sam $15.00). Not saved yet" instead of "until you say who it was for", with Save (just this one, the summary's Save) and Discard (To do again), each with Undo; an answer to look again sends you to its card |
| U3 | Activity | The answered row has a tag "Not saved yet: …" with what it does; its amount, category and badges stay what's saved; Discard takes the tag away |
| U4 | A person's page | "N answers about Sam not saved yet · Save" for answers that split with them, link their shares (a debt from before Tab included) or say they paid you back; what they owe stays what's saved |
| U5 | The summary's lines | Each names its payment's amount and day ("Jordan Lee −$30.00 · Dec 11 → just you"), the year when it isn't this one, so two answers on one name read apart; the button is "Save N", in reach at the bottom of a phone's screen |
| U6 | Save, then Undo | "N saved" with Undo (on the confirmation, until you go on): one transaction undoes every entry Save wrote (newest first, a new undo entry each, all or nothing: nothing if any changed since) and puts each answer back, not saved yet, only for the rows it undid; the numbers are as before Save, and Save saves them again |
| U7 | Three answers; Save on To review's header, the app-wide bar, Home's bar or a person's page | One tap saves all three (`?save=1` is taken off the address at once, so a reload saves nothing again); "3 saved" with What changed, the lines, Undo and Keep reviewing · N left (Back to Home when none); an answer to look again, or a payback whose split is held back, stays with its reason; Undo lands on Ready to save with all three back ([decision](decisions/2026-12-31_one_save.md)) |
| U8 | Home's review bar, To review's note, a payment in To review, the summary | One sentence, word for word: "Until you review it, a payment counts as yours in the bank's category. Your answers change the numbers when you save." (the summary and a card's note the second half); never "Nothing counts until you save" |
| U9 | Leaving the site with answers not saved yet; leaving while a change is unanswered; while a saved one is only read back | No "Leave site?": the answers are on the server; the browser asks only while the server hasn't answered a write; never while the screen is read back after one |
| U10 | The Split sheet, changed; saved; Save split with nothing changed | "Not saved yet" by Save split; "Split saved · Undo" after; "Nothing changed to save", never a standing "No changes" |
| U11 | Answer a card, Close, then Save on Home's bar | "1 saved · Keep reviewing · N left" where N is the count after the save, the same number the To review tab shows then and after a reload (the address drops `?save=1` without reading the screen again mid-save) |

**N. People, and what money in paid for** ([decision](decisions/2026-12-30_people_and_money_in.md))

| # | Case | Expected |
| --- | --- | --- |
| N1 | A Venmo row `Sean Diaz "coffee run ☕"`, a bank row "Zelle from Alex Chen" | One reader for a row's name: the Venmo row reads "Sean Diaz" with its note apart (quotes inside the note kept; no note, an empty one or nothing before the quote: the name as sent); the Zelle row keeps its name and is Alex's; a bank row with quotes is left as sent; the stored row never changes |
| N2 | Island Grind −$173.65; Sean, whom Tab doesn't know, Venmos +$47 | "What did Sean pay you back for?": every purchase, newest first, all history; tap Island Grind: one change adds Sean, gives him a $47.00 share and links it; your spend on it $126.65, Sean settled; one Undo takes all of it back |
| N3 | One payment, several purchases, a purchase they already owe on, what they owed before Tab, a refunded purchase | Amounts are editable; Save waits until they add up, or you choose to leave the rest on the payment; what they owe on a purchase is paid first, and a share only grows out of your own part; what they owed before Tab can be picked; on a refunded purchase only what they already owe (growing a share there is refused by name); "Income or a gift", Transfer and Refund are one tap |
| N4 | The sender's name matches two people, or no one | Two: Tab asks, never guesses; no one: "From Sean Diaz, as the bank names them. Who is this?", with Add "Sean Diaz" as a new person (added to People when you save what they paid you back for) |
| N5 | + Add person "Riley Kim", who already owes you $42.50 | One change: Riley and a starting balance, undone as one; Riley shows as a face on money-out cards |
| N6 | Rename a person | Through the write path; a name you already have is refused |
| N7 | Paid me back · Another way: Cash $20 on Dec 29 "at the bar"; then edit to $25; then Undo; Other "Apple Cash"; a transaction | Cash settlements of one payment, oldest first or the shares you tick; "Paid in cash · $20.00 · Dec 29 · at the bar" in their history; edit and Undo through history; more than they owe is refused; a payment whose last piece comes off goes with it; a transaction links to their oldest open shares |
| N8 | Remove someone | Only when nothing in Tab mentions them; Undo brings them back |
| N9 | People with nothing ever owed | Listed, "nothing yet" (not "settled") |
| N10 | The Link sheet, from a row, a person, a share or a loose flag | Always "What did they pay you back for?": nothing picked for anyone until you tap, and nothing after a save; what's owed (on purchases, and before Tab) follows who sent it, as Who is this? says (the sender Tab matched until you change it); no tabs, no "Nobody owes you anything"; Save never greyed out |
| N11 | Random charges, payments and picks | Rule 4 always holds: shares add up exactly to their row, and links never exceed the payment |
| N12 | A person's page, with their money in not linked yet: Alex's Venmos and his Zelle, Jordan's $25.00, a Mobile deposit, Sam renamed, then a "Sam Park" payment said to be his | "Waiting to link" at the top, above the big number: each unlinked payback Tab knows is theirs (their exact name, or a name they go by: `senderMatch`), what's left on it, newest first: "$25.00 from Jordan, Dec 24 · Venmo" with Link (its To review card, or the Link sheet: `linkHref`); linked in full it's gone, in part it shows what's left; Income, a name no one has, or a name no longer theirs isn't; nothing waiting, nothing shown. The sum line under the big number is gone, the tiles stay |
| N13 | Paid me back · Another way: How Cash, Zelle or Other; tick a share, untick it; Zelle $10; Edit | Two ways, Link a transaction and Another way; How is Cash, Zelle or Other (in your words), stored as the words ("Zelle"), so no data changes; the amount starts at what they owe now, or what the ticked shares have open; Zelle says a Zelle into a connected account shows up by itself; "Paid by Zelle · $10.00", and Edit opens on Zelle |
| N14 | One word list: a debt from before Tab, a link from a person's page, the hidden side of a pair | "What Alex owed before Tab" as a label on Home, People, the lists and To review's card, "what Alex Chen owed before Tab" inside history (never "Starting balance"); "Linked $26.00 from Jordan" (what it linked); the hidden side reads "Same money as Venmo −$32.00 · counted there", tagged "counted in Venmo" in Activity, and two transfers "same money" ("both between your accounts"); the ⓘ lines match docs/how_it_works.md (Before Tab, Owed to you) |
| N15 | Home's Owed to you with someone who has no Venmo username | No button in their row, the name never cut; one line under the list, "Add Jordan's Venmo username to send a reminder" ("Add Venmo usernames to send reminders" for several), opens the first of them's page with the field open; everyone has one, no line |
| N16 | Sam's page with 44 shares and 60 payback pieces | "Open": only what Sam still owes for (and what came loose), each share saying "$117.06 open" or "$57.06 of $117.06 open"; then "Paid back · N", folded, by month, one line per payment with the purchases it paid under it (each with Unlink), and settled shares saying "settled" |
| N18 | Sam owes $100.00 on two purchases (Ticketmaster Dec 2 $70.00, Carbone Dec 6 $30.00); his page, I covered it: $50.00; then Undo. Alex owes $40.00 on Los Tacos and $40.00 from before Tab | One button beside Paid me back, "I covered it", opens "You're covering Sam": the amount starts at what they owe on purchases (or what the ticked shares have open), the same list as Another way; "$50.00 moves into your spend · Sam owes you $50.00 after"; more than the shares have open is said before you save. One Save: the existing On me on each share it reaches, oldest first ($50.00 of Ticketmaster), your spend up exactly $50.00 and paid for others down the same, total paid unchanged, owes you down $50.00, the card's On me $50.00; one history entry, one Undo puts it all back. What they owed before Tab can't be on you: it stays, said in the sheet; with nothing left on a purchase the button goes. Never "paid you back" |
| N17 | Sam's page, Paid me back · Link a transaction, with two years of paychecks | Sam's payments first, then other money in, then money you said is Income last, under "Income", newest first in each |

**P. Editing a row, categories and Home** ([decision](decisions/2026-12-31_editing_a_row.md), [categories](decisions/2026-12-31_archived_categories_and_the_bank.md), [Home](decisions/2026-12-31_home_numbers_open_their_rows.md))

| # | Case | Expected |
| --- | --- | --- |
| P1 | Custom split (you $45.00, Alex $20.00, Jordan $0.00, Sam $15.01); remove Sam, from the saved split or while editing | His $15.01 spreads evenly over everyone left, the odd cent on you: you $50.01, Alex $25.00, Jordan $5.00; always adds up exactly |
| P2 | Custom on Ticketmaster $200: type Alex $60, Sam $40; then type your own; then type Alex $150; the review card's amounts the same way | You take the rest ($100.00, "the rest", as you type); once you type yours, "$30.00 left to place" under the amounts (quiet help, an error after Save); over: "$20.00 over: the shares add up to more than it cost"; the Split sheet and the review card use one model (`customSplit`) |
| P3 | Los Tacos $80 split even, add Sam, tap Custom | The fields start at the even amounts ($26.67 / $26.67 / $26.66), Sam's line in it; editing Alex moves yours |
| P4 | Pick Refund on money in; change the charge of Carbone refund | Refund is offered (the write path's own list, `typesFor`), asks "Refund of which charge?" from a plain list (purchases from before it with room for it, newest first), saves with Undo; the row shows Refund and "Money back from Carbone" |
| P5 | Carbone −$100, split with Sam, refunded $40 | The charge says "Refunded $40.00 · Carbone refund"; Sam's share "$50.00 − $20.00 refund = owes $30.00", yours "= $30.00 your spend" |
| P6 | A paired card payment | Same money shows the other row and "Not the same money: unpair"; unpairing saves with Undo and both count by type again (never re-paired by the sync, D7) |
| P7 | A transfer that isn't paired: Same money as…; from a purchase; a purchase hidden behind a transfer | A plain list of rows of the same amount within 10 days, newest first; tapping one pairs them (same way: the transfer you started from is hidden; opposite: the side money left, or the bank's beside a Venmo, `pairSides`); the money still counts once. From a purchase there's nothing to pick, and the write path refuses to hide a row that counts behind a transfer |
| P8 | Change a paired row's type to Spending, or to Refund; the counted Venmo of the same payment seen twice | A type the pair can't keep (`pairBreaks`) says it's paired and offers "Unpair and make it Spending" (or keep it paired): one change, one Undo puts back both; Refund offers "Unpair and pick the charge"; the counted Venmo retypes freely and stays paired |
| P9 | Change a category, a type, a note on the row screen | Each says "Saved" with Undo (5 seconds); Undo puts it back |
| P10 | An open share on a purchase | Paid in cash and On me are buttons on it (save at once, with Undo), Link a payment opens the share; history says "On me: Alex Chen's $40.00 on Los Tacos No. 1 → now your spend" |
| P11 | On me on a share, then undo an older change (the split) | Statuses come from how it was settled: "$26.67 on me · owes $13.33", never "Paid back", never listed as a link |
| P12 | The share sheet with nothing picked; scrolled to the end on a phone | Save is never greyed out and says "Pick a payment"; no payment shows under the Save bar |
| P20 | Archive Travel while the bank's Travel lands in it | Archive asks "1 bank category lands here. Move it to" (No category for a category under nothing, unless you pick: P42); one change, one history entry ("the bank's Travel now lands in No category"), one Undo puts both back; a new Travel purchase lands in No category; payments already here keep Travel |
| P21 | Archive Bars, sending the bank's Bars to Restaurants | New bar purchases land in Restaurants; a pick that is being archived, or already archived, is refused by name |
| P22 | The bank map and archived categories | Mapping a bank category to an archived one is refused ("Travel is archived: bring it back to use it"); bringing a category back leaves the bank map as it is; no change or undo may leave the map pointing at an archived category |
| P23 | Archive a parent (Food & drink with Bars and Restaurants under it) | They go together, with the bank categories landing in any of them; Bring back brings them all back; one under an archived parent can't come back alone ("bring back Food & drink instead") |
| P24 | Merge | Never into an archived category; Entertainment into Concerts moves its payments, the bank's Entertainment and what sits under it, and new Entertainment purchases land in Concerts |
| P25 | A map from before this rule (Travel archived while the bank's Travel still landed there) | The next sync moves it to No category before its new rows arrive, through the write path as the sync, with history; payments already here keep Travel; nothing to do the second time |
| P26 | Merge on the Categories sheet | Behind "Merge or archive"; always pressable: with nothing picked it says "Pick a category to merge into"; once picked it names what it does ("Merge 2 payments into Entertainment") |
| P27 | Archive on the Categories sheet, at phone and laptop size | Asks where the bank's categories go, names them; after, "Bank's Travel →" shows where it now lands, never a stale "No category"; Undo from Recent changes puts both back |
| P28 | Finding Categories | "Edit categories" on Home's By category heading and "Edit categories…" in the category picker; its back link returns to Home, the row or the review card (only Tab's own pages), else Accounts |
| P29 | Categories' words and order | "1 payment", "0 payments", never "rows"; every category list (Categories, the picker, filters) sorted by name |
| P30 | Each row's part of Home's numbers (a split, on me, a refund, a pending charge, a transfer; and 2,000 random ledgers) | One definition, `rowTotals`: the period's your spend, total paid, paid for others and pending are exactly what its rows add, number by number |
| P31 | Home's category groups | A subcategory's your spend is its parent's group, no category is No category; Other is exactly the groups not on top |
| P32 | Tap Your spend, Total paid, Paid for others or Pending for December, before and after on me and a split | Activity lists exactly the rows that add to that number (none that add $0), and they add up to Home's number |
| P33 | Tap each category line, No category and Other (a row from before your start date with no category included) | Each lists exactly the rows of your spend in it and adds up to its line; together they're every row in your spend, each once |
| P34 | The line over Activity when it lists one of Home's numbers | "Your spend in December 2026: $X · your share of these payments" (Total paid, Paid for others, Pending, a category, No category, Other, a custom range likewise); gone once a search or another filter narrows the list |
| P35 | Set Jordan's Venmo username "@jordan_lee-1"; a bad one; the same again; clear it; another user tries | Saved without the @, in history ("Venmo username: none → @jordan_lee-1"), Undo takes it back, renaming keeps it; "jl" or "jordan lee" refused ("A Venmo username is 5 to 30 letters, numbers, - or _"); empty clears it; another user's friend "isn't here" |
| P36 | Everyone who owes you, on Home and People | Each has their username or none (Remind, or counted in the one line under the list); People lists them in Home's order, most owed first |
| P37 | Phone and laptop: tap each of Home's numbers and Other | Activity's line names it with the same amount; Paid for others leaves out a row that's only yours; Clear filters shows the whole list |
| P38 | Other on Home's by-category list | A link with a chevron, like every line |
| P39 | Jordan owes you and has no Venmo username | No Remind in his row; the one line under the list ("Add Jordan's Venmo username to send a reminder", N15) opens his page with the field open; a bad one is refused in the sheet; saved, Home shows Remind with a Venmo request to him; clearing it says so, with Undo |
| P40 | Typed yours on a custom split, $30.00 left to place; tap Put it on me (Split sheet and review card) | You take the rest again: yours $130.00, "Adds up to $200.00 ✓", and it saves; for any amounts typed, what's left is exactly the row less the shares, and the shares save only when it's $0.00 (random cases) |
| P41 | Remove Sam ($40.00) from a saved custom split, or ($26.66) while editing | Before you save: "Sam Park's $40.00 spreads to Alex Chen and you, $20.00 each.", read off the split the save leaves; the amounts shown while editing are exactly what `removePerson` saves on that split, for any amounts (random cases) |
| P42 | Archive Bars, which sits under Food & drink | "Move it to" starts on Food & drink (No category only when you pick it, or when it sits under nothing); the write path does the same when none is given |
| P43 | Map the bank's Entertainment to Concerts, or archive Travel, with an untouched payment already in it | It keeps Entertainment (Travel) with no labels of yours: as is (`changedByYou` false), its type the bank's (`asIsType`); the entry's patches hold where it landed (`landed`), never labels; one Undo puts the map back and the row follows it; a row you labeled keeps your label |
| P44 | Merge Entertainment into Concerts after a remap kept a payment in Entertainment | It's in Concerts, still as is |
| P45 | The bank sends a new version of a payment a remap kept | The kept category moves to the new version with it (`carryLabels`), still as is |
| P46 | `changedByYou` on a row: as is, kept by a remap, a category you pick, then Undo | false, false, true, false; a row with labels of its own counts by them, one without by the bank's |
| P47 | Labels an older remap wrote (before remaps stopped writing any): a card payment frozen as Spending; one you then changed; one you changed and undid; one carried to its next version; one an older merge wrote; then Undo of Tab's entry, after a remap since | At the next sync (and `categories:backfill`), the remap's alone come off (the carried one and the merge's too), through the write path as the sync, one entry: same category, the bank's type again (the card payment is a Transfer); yours stay exactly as they are, and so do labels an Undo of yours put back; nothing the second time; Undo of Tab's entry works even after a remap kept the row since, and those labels are yours from then on, a later merge included (`remapOnly` reads whose they are from history) |

**Q. Rows you add** (cash and other money your bank won't show; [decision](decisions/2026-12-31_rows_you_add.md))

| # | Case | Expected |
| --- | --- | --- |
| Q1 | ATM −$200 (a bank row); add a $60 cash dinner, split 3 ways; Alex links $20 from Venmo; Sam's share on me | Your spend and total paid stay $200.00, paid for others $0.00; Alex and Sam owe $20.00 each, then Alex $0.00; on me changes only what Sam owes |
| Q2 | 2,000 random ledgers, then a row added, split, linked to, paid in cash, on me, or paying shares back | Your spend, total paid, paid for others, by category and pending never change; it adds $0.00 to each of Home's numbers; the money rules hold; owed to you = paid for others + their shares of rows you added + starting − paid back |
| Q3 | A row you added made a Transfer or a Refund; a bank refund of it; the same amount on Venmo | Refused by the money rules ("never a transfer or a refund", "can't be refunded"); never paired, never a tie |
| Q4 | Money in you added | Pays shares back like any money in; as Income it counts as income |
| Q5 | Add the $60 cash dinner in Restaurants; Undo; undo that | A row of provider "manual", on no account, what you entered as its raw JSON, version 1; reviewed, never in To review; history "Added by you: none → Dinner at Lupa · −$60.00 · Dec 12, 2026 · Cash · Restaurants"; Undo marks it removed and it's gone everywhere; undoing that brings it back as it was; once it's split or linked, undoing the Add is refused ("Something was done to that payment since (a split, a link, a note): undo that first") until those are undone |
| Q6 | Split it with Alex and Sam; link Alex's $20 Venmo to his share | Owed to you +$40.00, then Alex's $20.00 settled; December's your spend, total paid and paid for others unchanged |
| Q7 | Change it to $66 with its split, link and note; Undo; change it again; switch money out to money in | Version 2 stored (version 1 kept, removed); shares $22.00 each, the link and note carried; its history has every step from before the change; Undo makes version 1 current at $20.00 each, refused while something done to version 2 since (a link) would be left on it; the next change is version 3; switching ways is refused while it's split or linked, then starts over as is (a Payback, all of it left) |
| Q8 | Delete it while Alex's Venmo is linked to it; Undo | The row and its split go, nothing in the database points at it but history; Alex's Venmo has $20.00 left again, flagged "Alex Chen's $20.00 payback is no longer linked: the payment it paid for was deleted"; Undo brings all of it back |
| Q9 | Change or delete a bank row; edit a stored row in the database; a bank row on no account | Refused: "Only payments you added can be changed or deleted: the bank's stay as it sent them"; the database refuses both |
| Q10 | No amount, over $1,000,000, a day that doesn't exist, no name, no how, a category on money in, a gone or archived category, an account id, fractions of a cent | Each refused in words ("Type how much it was", "Say how you paid"…); an unknown field or a fraction isn't a change at all |
| Q11 | A refund or a Same money as… pick, with a row you added in reach | It's never in the list of charges to refund or rows to pair, and the write path refuses both |
| Q12 | Another user edits, deletes, splits or reads a row you added | "That row isn't here"; they see none of it, nor its history |
| Q13 | + Add on Activity: a $60 cash dinner, Dec 12, Restaurants; then Undo from its history | Opens on its own screen saying Added (with Undo), "Added by you · Cash", only Spending to pick, "not in your spend or total paid"; in the list as "Added by you · Cash"; Home's your spend unchanged; Undo says Gone, with Undo back |
| Q14 | On screen: split it 3 ways, link Alex's Venmo from his share | Alex paid back, Sam owes $20.00; Home's your spend unchanged |
| Q15 | Change it to $66 on its screen; Undo from the notice | Its next version opens, saying Saved with Undo, $22.00 each, history with every step; Undo opens the first version again at $20.00 |
| Q16 | Delete it; Undo; delete again; a bank row | Asked once ("Delete Dinner at Lupa? You can undo it."), then Deleted under its name, with its history and Undo; Undo brings it back; gone from Activity; a bank row has no Change or Delete |
| Q17 | + Add on Home (laptop), not on a phone; money in, Other, no words, then "Apple Cash" | Home's + Add only on a laptop; money in has no category and asks "How you got it"; Other without words says "Say how you got it"; saved, "Added by you · Apple Cash", Income or Payback to pick |
| Q18 | Answer the Delete's flag ("It's handled"), then look at Undo; undo the sync's carry to a bank row's next version once the old one is superseded | Undo is offered only while it works (the button asks the write path's own `undoEntry`, also for an Add or a change split or linked since): "This changed again since: undo the newer change first"; "That version of this payment is gone, so there's nothing to put it back on"; the Deleted screen promises Undo only while it's there; otherwise it says "Something it was linked to, or someone on its split, changed since, so it can't come back as it was" (never an instruction it can't lead to) and offers Add it again, with its amount, day, name and how you paid filled in |
| Q19 | + Add a $60 cash dinner, tick Alex and Sam under "Who was this for?" | The faces show $20.00 each as you type; "Cash came out of your bank earlier (an ATM), so this doesn't add to your spend again. Split it to track who owes you."; one change, "Added by you: … · split with Alex Chen, Sam Park"; owed to you +$40.00, your spend unchanged; one Undo takes both; money in has no faces and the write path refuses a split on it |

**S. Finding anyone to split with, and who sent a payment** ([decision](decisions/2026-12-31_people_picker.md))

| # | Case | Expected |
| --- | --- | --- |
| S1 | Find "alex", "CHLOE", "artin", "sam" among Alex Chen, Sam Park, Chloé Martin, Rosa Samuels; "Riley"; "alex chen" | Case and accents aside, anywhere in the name; a word starting with it first (Sam Park, then Rosa Samuels), otherwise in the faces' order; "Riley" finds no one and is offered as someone new; "alex chen" isn't (the write path's own rule: you already have him) |
| S2 | Nine friends, To review's Los Tacos: type "chloe" under the faces | Four faces show (the people you split with most, as before); Chloé Martin (7th) is found, tapped is ticked, her face joins the row, and stays when you untick her |
| S3 | See all 9, tick Casey, Show fewer | Everyone as faces, scrollable; Casey ticked; Show fewer keeps every ticked face |
| S4 | Type "Dana Fox" (no one has it); then "dana fox" | The last option is "Add “Dana Fox” as a new person": added (a new person, saved), ticked as part of the draft; the second time she's found and not offered again; Next drafts all of it, Back opens it as drafted |
| S5 | On a laptop: /, "morgan", ↵; "Riley Ko", ↵; out of the search, 2; ↵ | / goes to the search; ↵ ticks the top match and never answers the card; ↵ on a name no one has adds them; 2 ticks the second face shown; ↵ answers the card |
| S6 | The Split sheet: find Priya, tick, Save split | The same picker; the tick is the sheet's draft, saved only by Save split |
| S7 | A name the write path refuses, added from the picker, on People's + Add person, or in a person's sheet (a bad Venmo username) | Why, said once, where you typed it; never again in the page's notice |
| S8 | The Split sheet's faces, with Jordan on more splits than anyone | The review card's order (the people you split with most first): Jordan first, not the order people were added |
| S9 | A Venmo +$30.00 from "Sam P" (no one's name): Who is this?, Sam Park, Ticketmaster, Save; Undo | "From Sam P, as the bank names them. Who is this?"; picked, "Sam P is Sam Park · Change", "Tab remembers this when you save what they paid you back for"; saved as one change: the payback and "Sam P is Sam Park" in its history; Undo takes both back |
| S10 | A second payment from "SAM  P" | Sam's by itself (case and spaces aside): the card says "Sam P is Sam Park" and asks about his open shares; the Link sheet too; nothing new to remember when it's linked |
| S11 | A payment from "Riles": type "Riley Stone", Add as a new person, pick a purchase, Next, Save; a 41-letter name | Not saved yet: Riley isn't on People until Save; then Riley Stone is, goes by Riles, and the next payment from Riles is his; a name the write path would refuse says why where it was typed |
| S12 | Tab takes Sam P to be Sam; Change, Jordan Lee, Save; Jordan Lee's Venmo linked from Alex's page or share, or said to be Alex's | One person per name: Sam P is Jordan's now, not Sam's; a link that doesn't say who sent it teaches nothing, and Jordan Lee stays Jordan's own name (no "Tab remembers this" either); someone new named Sam P, or a rename to it, takes the name: Sam P is theirs by name; an Undo that would bring it back for someone else is refused in words |
| S13 | Sam's page: Payments from these names are Sam; Remove Sam P; Undo; forget a name Tab doesn't know; remove someone on nothing who goes by a name | Listed; removed with history ("Goes by: Sam P → none") and Undo; payments from Sam P ask again; an unknown name is refused; the names go with them, and Undo brings both back; undoing an old Add for someone who still goes by a name is refused in words, never a database error |
| S14 | A bank row with no person in its name ("Mobile deposit") paid back to Sam | Never remembered: a bank's own words never become anyone, aren't offered as a new person, and the card says "From Sam Park", never "Mobile deposit is Sam Park" |
| S15 | Dinner at Lupa −$90.00 drafted as split with Sam; Sam Park's Venmo +$30.00 in To review: Something else, the dinner, Next, Save | Sam's open shares come first, the dinner "Drafted in To review", Sam owes $45.00; linking it is a draft; Save saves the split, then the payback: Sam owes $15.00 on it |
| S16 | The same Venmo's Link sheet, opened by its address | The drafted share shows, marked; tapping it doesn't tick it and says "Sam's share of Dinner at Lupa is drafted in To review, not saved yet", with Open in To review (this payment's card) |
| S17 | Link on the row screen of money in whose To review card is its payback card; one whose card is a match to pick or a pending pick; one out of To review | The first opens that card, where answers compose; the others open the Link sheet |
| S18 | Sam's page, Paid me back | "Sam's open shares" lists the dinner, $45.00, Drafted in To review, with Open in To review (the dinner's card); nothing pays it until it's saved |
| S19 | "Zelle from SAM P PARK" +$60.00 in To review, nothing typed in Who is this? | Every one of your people is listed under the search, in the faces' order (most split with first), above "Add “Sam P Park” as a new person" (the name as the card's title reads it); ↵ with nothing typed picks no one; the card's face is S for the sender, muted, never the row's "Z" |

**T. Finding things in Activity** ([decision](decisions/2026-12-31_activity_you_can_find_things_in.md); T9–T18: [Activity at real size](decisions/2026-12-31_activity_at_real_size.md))

| # | Case | Expected |
| --- | --- | --- |
| T1 | A payment from another year (Jan 14, 2025), split with Alex, on every screen it shows on: Activity (list, header, laptop table), its row, Split, Alex's page, Home's oldest, a payback card; a sync time and a change in history from last year | Every date says "2025" ("Tue, Jan 14, 2025"); this year's say none; a range names both years when they differ ("Nov 20, 2026 – Jan 2, 2027"); one formatter, with this year read once on the server |
| T2 | Activity's date chip and Filters on Thu, Dec 31, 2026; Home's period control | Any time · This week (Sun Dec 27 – Sat Jan 2) · Last week · Last 30 days · This month · Last month · This year · Last year (the weeks, months and years are Home's own periods; Last 30 days: T17); Home gains Week (its arrows move a week); the chip and the header name the preset ("This month"), else the days; × takes the dates off |
| T3 | The header over Activity | Names what's listed, then how many and when: "All payments · 897 payments · Jan 1, 2025 – Jan 2, 2027", "“whole foods” · 2 payments · Nov 20 – Dec 8", "“whole foods” · Not linked · 0 payments"; the totals line under it doesn't repeat the count |
| T4 | A split row; a person filter | "with Alex, Sam" on a phone, a People column on a laptop (first names, whole names when two share one); with Alex's filter, "Alex's share $70.00" |
| T5 | Months on Activity | A sticky header per month with the month's your spend (a Home number's own amount when opened from one), the same as Home's for that month; tapping it lists every month by year with its count, and picking one scrolls the list there, drawing it down first |
| T6 | A laptop, then a phone | A table: Date · Name · Category · People · Amount (Account too once the table is 44rem wide: T13), sticky column names, the badges the columns don't already say under the amount; a click shows the whole row beside the list, editable, Open (or Enter, O) its own screen; Enter on a row reached with Tab opens that row; a phone's tap opens the row's screen |
| T7 | Home's Week, Month, Quarter or Year from where you are, on Thu, Dec 31, 2026 at 9pm New York (already Jan 1 in UTC), and at random clocks (Sunday midnight, a month's last second, Dec 31 to Jan 1, the clocks changing) | Week from this month is this week (Sun Dec 27 – Sat Jan 2), never the month's first week; Month from this quarter, year or week is this month; from a period gone by, its last part; every payment Home and Activity show in a period falls inside it (its purchase day in New York) and every payment inside it is shown and counted in Home's numbers; while Activity's list for new dates, a view or a filter is on its way, the header says "Finding…" over a loading list, never the last list's payments or totals (only a search being typed keeps the last list, dimmed); a list that can't be read says "Couldn't load these payments" with Try again, never loading for good |
| T8 | Alex's $40 Venmo linked only to his starting balance; Activity filtered to Alex | Lists the Venmo, as Alex's page does |
| T9 | Every count on every screen: Activity's header and "Show N payments", a month's count, "Showing N of M", To review's counts and its Save, saved and undone notices, the sidebar's, Home's (need a category, money left), Insights', Categories', Accounts', Sync now's and History's words | One formatter: "2,491 payments", "1 payment", "1,200 to do"; never "2491" |
| T10 | An account named in a list (Activity, Home's Recent, a row's pair and links): Chase Sapphire Preferred ··1007 at Chase; Venmo; an account whose bank isn't known | "Chase ··1007" (the bank, from its login, and the last four); "Venmo"; its own name with the last four; search finds what the list says |
| T11 | Income filed under Gifts, then under Income; a refund of a dinner; a transfer | "Income · Gifts", then just "Income" (never "Income · Income"); "Refund · Restaurants"; "Transfer", with no "transfer" badge repeating it in the list |
| T12 | A phone's line under a row's name | What it is first ("● Entertainment"), then the account ("Chase ··4821"), then "with Alex"; the category is never cut, the account gives way first |
| T13 | A laptop at 1440px, then 1280px | The table runs up to the row panel (no cap beside it), with the Account column and nothing cut that fits; at 1280px the table is narrower than 44rem and the Account column goes (the panel names it) |
| T14 | Filters' Amount: at least $100.00; exactly $86.40; "abc" | Rows of $100.00 or more, in or out; both −$86.40 Whole Foods; "abc" says "Type an amount, like 25.00, or leave it empty for any amount." once you press Show, which is never disabled; each is a chip that takes it off |
| T15 | The chips: To review, Split, To sort; Filters' Status | To review lists exactly the rows in To review; Split the rows someone else has a share of (an even split, one all for Sam), not one that's only yours; To sort the payments in No category from your start date on (H8); the sheet's Status is the same choice; Transfers are Filters' Type |
| T16 | Filters' Order: Biggest first, then the chip's × | One list, biggest first either way the money went (a tie newest first), each row with its date, no months; pages and J/K follow that order; the header doesn't name it, its chip does; × puts it back in months; switching never shows the old order in the new shape |
| T17 | The date presets on Thu, Dec 31, 2026 | Also Last 30 days (Dec 2 – Dec 31) and Last year (2025), named on the chip |
| T18 | Activity's chips at 390px, in dark mode, with filters on | They wrap: none is cut at the edge and there's no scrollbar; the browser's own scrollbars and controls are dark at night |
| T19 | A card at American Express (Amex Gold ··1008), in Activity at 1440px, on a phone's row and on a To review card | "Amex ··1008" everywhere a list names it (the one account-name function's short form: a fixed list of short bank names, a bank not on it keeps its name, Venmo stays "Venmo"), never cut; its own screen keeps its whole name |

**V. Each screen gets only what it shows** ([decision](decisions/2026-12-31_screens_read_what_they_show.md))

| # | Case | Expected |
| --- | --- | --- |
| V1 | Every screen (Home, Activity and its search, To review with and without a card asked for, a row's screen for every row, Categories, the rest) on the made-up December with splits, a payback, cash, a refund and a note | Every row the screen holds reads as it does in your whole state: its labels, what's owed and settled on each share, "$X left", its refunds, its fingerprint for drafts, its sheet; To review's queue is the whole state's; people, categories and starting balances whole; no provider's own words |
| V2 | Ticketmaster's screen | Holds Ticketmaster, the Venmo linked to Alex's share and To review's cards; not a row with nothing to do with it |
| V3 | Random sets of To review drafts (splits, paybacks to shares and to purchases, someone new, a refund, a type), planned on a screen's slice | Every purchase (the money-in card's and the Link sheet's), every charge a refund could be of, a person's drafted shares and who a payment pays back, oldest share first: exactly as on the whole state |
| V4 | A made-up user at a real user's size (two years, about 3,150 rows) and the same with one year | Each screen's bytes about the same at both (under 250 KB; To review under 400 KB), the whole state twice as big at two years |
| V5 | A change on a row's screen; Activity's search typed fast; a pick beside the list | Only that screen is read again, by its key; a reply for older filters never shows; picking a row that's here reads nothing |
| V6 | Scrolling to the end of Activity's first page | The next page comes after the last row drawn, its rows joining the screen's in your history's order; nothing more to draw, no read |
| V7 | A new server render (a sheet saved, a sync) while a screen is on; Back or Forward to a screen seen before; Activity scrolled past its first page or with a row beside it | The layout's read (To review's queue) is laid over the screen's: its own rows and numbers stay, and it never clears the reload notice; a screen brought back is the one on screen at once and is read again (Home never blank, never another period's numbers), never clearing the notice; Activity's render of its first page is never shown over the rows drawn: the list is read at its size, and if that fails, "This may be behind. Reload to see the latest." (never "Saved.": nothing was) |
| V8 | A payback linked to a purchase the bank then dropped, and one from a payment it dropped | Each screen's slice holds the dropped row its paybacks go through, so what's settled and "$X left" read as the whole state does |

**X. Money in at real size** ([decision](decisions/2026-12-31_money_in_real_size.md))

| # | Case | Expected |
| --- | --- | --- |
| X1 | The Mobile deposit +$500.00 in To review (no one's name); its Link sheet | No From, "What's this $500.00?", the main button Who is this? (X8), Income or a gift beside it; no purchase list and nothing offered as a new person until you say who sent it; then "What did Sam pay you back for?" |
| X2 | Alex owes $40.00 on Los Tacos (Dec 10) and $40.00 from 2025; his +$40.00 | His open shares newest first, the 2025 one saying 2025, none ticked, even the one of exactly the payment; Link · Next until you tick one, then Yes, link $40.00 · Next; every purchase 25 at a time with Show more, a pick further back still shown |
| X3 | "Zelle from Alex Chen" +$110.00; Alex's Venmo; the deposit | "Alex Chen paid you · Zelle"; "Alex Chen paid you"; "Mobile deposit" |
| X4 | A money-in card with a long list, on a phone | The main button stays in view at the bottom of the screen; one scroll, no list scrolling inside the card |
| X5 | Sean's +$47.00 of Mon, Dec 28: "What did Sean pay you back for?"; a filter that only matches a later purchase | Open shares first, then What Sean owed before Tab, then purchases up to Dec 28, newest first (Dec 26 first); Bar Goto (Dec 31) and the other later ones folded under "Later purchases · 3", opened with a tap and kept open by a pick among them; the filter says "None up to this day: see Later purchases, below." and the fold counts its matches; nothing ranked by amount ([decision](decisions/2026-12-31_money_in_finds_the_purchase.md)) |
| X6 | Save · Next with nothing ticked; then Leave it unlinked · Next | "Tap what Sean paid you back for" right above the main button, both in view; nothing drafted. Leave it unlinked drafts it; saved: out of To review, "$47.00 left", the summary line "left unlinked · $47.00 left" |
| X7 | What Sean owed before Tab ticked for someone new; with a purchase for Sam; twice in one answer | It takes what's left ($47.00, changeable); saved: Sean added owing $47.00 from before Tab (your start date), paid by this payment, settled; one history entry and one Undo take all of it back; with a purchase both are paid in one change; two before-Tab amounts are refused ("one amount: pick it once"); with a balance from before Tab already open, that balance is the line instead |
| X8 | Sean Diaz's Venmo and the Mobile deposit, no one said yet (Activity: "Payback · $47.00 left"); payroll the bank calls income | The main button is Who is this? (pressed: "Say who sent it first, or tap Income or a gift" at the button, the search focused, nothing drafted), Income or a gift a side button; income stays Income or a gift · Next: the card saves what Activity says it is |
| X9 | Sam's page, Paid me back · Link a transaction, with Venmos from "Sam P" (remembered as Sam), "Sam Park" and "Samantha Reyes" | "Sam's payments" first (Sam P, Sam Park, and any already linked to him), newest first, then "Other money in" with Samantha's: part of a name is never a match |
| X10 | A Venmo from "Sam P" and one to "Sam P" after you said Sam P is Sam Park; one from "Sam Park" | "Sam P → Sam Park" in Activity (both ways) and on the review card; "Sam P is Sam Park" on its screen; nothing extra for his own name |
| X11 | "AMC", "CVS", "MTA*NYCT PAYGO", Plaid's merchant name "AMC Theatres", and "Zelle from SAM P PARK" | One function reads every row's name (the review card's too): a merchant reads as Plaid's merchant name when it sends one, else the bank's own text, never re-cased ("AMC", "CVS", "MTA*NYCT PAYGO" everywhere); only a person read from a Zelle or Venmo sender is title-cased: "Sam P Park" in the card's title and in "Add “Sam P Park” as a new person" |

**W. Review cards, faster and without surprises** ([decision](decisions/2026-12-31_review_cards_faster.md))

| # | Case | Expected |
| --- | --- | --- |
| W1 | The category search: "gift" + Enter with Gifts listed; "coffee" (under Food & drink); "travel" with Air travel and Travel; "bars" with Bars archived; ↓ then Enter; ↓, Escape, reopen; "Pet stuff" + Enter | Enter starts on the exact name typed (or its Bring back), else the first match: Gifts with no "gift" made, Coffee (its parent is a label, not a choice), Travel, Bring back “Bars”; ↓ moves; a reopened list starts on its first line; "Create “Pet stuff”" is its own line, Enter picks it only when nothing matches |
| W2 | The picker on a card or a row | Suggested first: the bank's guess, then this merchant's last two categories (newest first, each once, none archived), then every category A–Z |
| W3 | A money-out card with No category; its answer on the summary | The category row says "No category · pick one"; the summary lists it first, under "Still no category", with "· No category" on its line; a category picked takes it out |
| W4 | Sweetgreen −$17.45, Jordan on 3 past Sweetgreen splits among 8 answered Sweetgreen rows; Lilia split with Alex 3 of 3 | Jordan isn't ticked (3 of 8 is no split); Alex is, "you split Lilia with them 3 of 3 times"; a row still in To review counts against no one until answered; the faces stay in the one order, most split with first, on the card and the Split sheet alike (W10) |
| W5 | Two $32 Venmos (Dec 19, 20) and the Chase $32 (Dec 21) that's one of them | The "which one" card comes before both Venmos, not after |
| W6 | The faces on a laptop | Every name whole ("Jordan" with its key), a long one on two lines; never cut |
| W7 | The phone, on any screen but To review; Home's header | The bottom bar is Home · Activity · To review · People · Insights, five places; To review carries the queue's count (Home's number), one tap opens it; none on To review itself; Accounts & settings is a 44px gear in Home's header (Categories inside, as before), current in no tab; the laptop's sidebar keeps every place and has no gear ([decision](decisions/2026-12-31_review_card_layout.md)) |
| W8 | Any card, at 390px | Its line reads "Wed, Dec 2 · Chase ··4821": the day first, then the bank and last four (Venmo reads "Venmo", no digits, in every place an account is named), never cut before the day; "MORGAN DIAZ paid you" reads "Morgan Diaz paid you" (a person), a merchant as sent ("AMC" stays "AMC") |
| W9 | Skip a card; close and come back; reload | It waits after every other card, marked Skipped in the list, in the order skipped; coming back starts on the next card; answering or opening it un-skips it; a new tab starts fresh |
| W10 | Two money-out cards in a row; a Save in between; the laptop list clicked, then ↵ | The faces in one order, most split with first (whole history), the same on both and after the Save (someone added goes last), "Most split with first" on the card; a pre-ticked face stays ticked in place; ↵ answers the card picked from the list |
| W11 | More options for this payment, then Back | The payment's screen says "‹ To review" and goes back to the same card; any other `back` falls to Activity |
| W12 | The review header; the laptop list; a money-in card with no shares | One counter, "N to do · M not saved yet" (no "Card 1 of N", no bar); each list line has its day; the keys line lists only the card's own keys (no "1–9 tick shares" with none to tick) |
| W13 | A Restaurants card at 390px, light and dark; at 1440px | The category takes the width it needs, never cut ("Restaurants", not "Restaura…"), with "bank's guess" on a second line under it on a phone, beside it on a laptop |
| W14 | The faces on To review's card, Add's "Who was this for?", and Who is this? | One order everywhere (most split with first, as To review's sitting froze it) |
| W15 | To review's sticky button bar at 1440px, at 100%, 125% and 150% zoom, light and dark | No hairline along its edges: the bar paints its backdrop on a layer of its own that fades in over what scrolls under it |

**Y. Insights** ([decision](decisions/2026-12-31_insights.md))

| # | Case | Expected |
| --- | --- | --- |
| Y1 | 2,000 random ledgers (splits, on me, refunds, income, transfers, paybacks, pending, removed and added rows, late-night purchases) over random ranges | Every breakdown (by category, by Home's groups, by place, by month) adds up to the range's your spend to the cent; each part's payments are the rows adding to it, and their totals are the part |
| Y2 | The same, this month against last | Every category in either month; the nows add up to this month's your spend, the befores to last month's; the lead is the biggest move the way the whole moved, "most of it" only past half and never more than all of it |
| Y3 | Rent both months, dinner split three ways, two Blue Bottle coffees written two ways, a gift, a refunded November flight | Bills same, Food & drink and Gifts new, Travel $386.20 less, the biggest change (not "most of it": more than the whole $301.02); Blue Bottle one place, 2 payments; Food's subcategories $30.00 and $13.00 |
| Y4 | Averages and percents | To the cent, halves away from zero ($49,368.87 over 12 months is $4,114.07); a percent in tenths; none over $0.00 or less |
| Y5 | Every number on Insights for December, November and 2026, with every category opened | Activity's read for its link lists the same amount and the same count, under a line naming your spend |
| Y6 | The lines of a month and a year | Add up to Home's your spend for the same days, and last period's to its; a category's subcategories (and "Other", its own payments, last) to its line |
| Y7 | The address; a category in a month it has nothing in; months before your first payment, still to come, or under way | This month by default, a week shows as its month nearest today; the category stays open at $0.00; no bar and not in the average; a month under way has its bar but isn't in the average, or compared with it |
| Y8 | Phone and laptop: Home's By category, Month and Year, ‹ › | Opens Insights on December 2026, the Insights tab current; Year says "about … a month"; ‹ goes to 2025 |
| Y9 | Phone and laptop: your spend, November, each category (laptop: from the table), three top places, December in the month list | Each opens Activity with the same amount on its line and the same number of payments; the categories add up to your spend |
| Y10 | Phone and laptop: Food & drink opened (Activity's filter chips come first after the dates, in view on a phone) | A screen of its own on a phone, beside the table on a laptop (its row picked out), with a December / November key; its subcategories add up to it and open their payments; See all N payments · $X opens exactly N payments adding to $X |
| Y11 | The laptop's sidebar on Categories, Accounts and Insights; Categories opened from the sidebar or Insights | Categories is current on Categories (not Accounts); Insights on Insights; Categories' back link names where you came from ("‹ Insights", Home, Activity, People, with that screen's query), Accounts only from Accounts |
| Y12 | "I want to rename Food": from Insights, phone and laptop | Food & drink, then Rename (2 taps): the sheet opens with its name ready to type; saved, the page says Food; Archive opens Merge or archive; a subcategory opens its own page with its way back; Edit categories opens Categories and comes back to Insights; the sidebar's Categories |
| Y13 | The change and a percent in words; what each line opens | "$112.45 less", "$22.24 more", "same", "new" (spend where there was none; gone is "less"); the lead always an amount ("Most of it: Gifts, $42.18 more"); "61.6%"; a category, its own payments (`own=1`), No category (`category=none`, the same filter Activity's Filters set), a place (`place`) |
| Y14 | Blue Bottle written "BLUE BOTTLE  COFFEE" in March, " Blue Bottle Coffee " and "Blue bottle coffee" on Dec 11, a removed one on Dec 30; the rows in any order | The place is "Blue Bottle Coffee": the newest purchase day, the smaller id on a tie, never a removed row; Insights and Activity's line and chip name it by the same rule over your whole history (`placeNameOf`, `ActivityPage.placeName`), so 2025's list of a place written in capitals then reads "Blue Bottle Coffee in 2025" as Insights does |
| Y15 | Insights on Fri, Jan 1, 2027 (and Dec 15, 2026), New York time; December on Dec 31; a year on Jan 1 | A month under way is compared with the same days of the one before: "So far, $X less than the same days of December (Dec 1: $Y)", lines, key and table too, each before-amount opening exactly those days; on its last day and once it's over, with the whole month before; a month's last day is the other month's last day (Mar 31 → Feb 28, Feb 28 → Jan 31); a year under way against the same days of last year ([decision](decisions/2027-01-01_insights_so_far.md)) |
| Y16 | January 2027's chart, and 2027's | A month's chart is the twelve months up to it (Feb 2026 – Jan 2027: November and December show on Jan 1), a category's too; a year's is its own twelve |
| Y17 | "Most of it" and the chart's words | "Most of it: Food & drink" only when its change is more than half of the whole's and no more than all of it ($199.87 of a $195.77 drop is "The biggest change"); a touch screen says "Tap a month in Each month as a list", only a mouse "Click a month" |

**Z. Tests that can fail** ([decision](decisions/2026-12-31_property_tests_awaited.md))

| # | Case | Expected |
| --- | --- | --- |
| Z1 | A random-case test whose property fails (one of Alex's splits a cent over its row) | That test fails, with the split that broke it; `fc.assert` without `await`, or any other promise left unhandled, is a lint error in the ledger, the web app and their tests |

**O. Undoing a link** ([decision](decisions/2026-12-31_undoing_a_link.md))

| # | Case | Expected |
| --- | --- | --- |
| O1 | Pietro's Pizzeria −$60.00, just you; Sam's +$20.00 "paid back for" it; then unlink, as "Sam wasn't in this" and as "Just unlink"; random purchases and splits | Sam's share says which payment made it (stored and read back); "wasn't in this" is one change: no link, Pietro's yours at $60.00, the Venmo $20.00 left, every balance and total as before the payback, and one Undo brings back both; "Just unlink" keeps Sam owing $20.00, and the share is simply his (asks nothing next time) |
| O2 | The same on a purchase split evenly with Alex; an even split you made with Sam on it; making the Venmo Income | Sam's $20.00 goes back to you, Alex stays $30.00 (removing Sam the usual way would make Alex $40.00); an even split re-splits among everyone left; Income with "remove Sam" takes the share off in the same change, without it Sam owes $20.00; either undoes in one step |
| O3 | Unlink-and-remove on a share the payment didn't make (Alex's Venmo on Ticketmaster, which you split; a share Sam had that his payback grew; Sam's second payment to the share his first made) | Refused in words, nothing written; the second payment's unlink keeps the first's record; taking the first back leaves the second's link loose, to link again |
| O4 | Sam's marked share when Jordan is added and taken off, when Alex pays for the same purchase, when the purchase posts, when Sam's Venmo posts | The record stays with Sam's share; a posted payment carries it |
| O5 | Sam's Venmo's screen | Linked to lists Pietro's Pizzeria · Sam Park's share · $20.00 · Unlink; Unlink asks "This payment put Sam on Pietro's Pizzeria. Was Sam in it?"; "Sam wasn't in this" saves, Undo brings it back; fits at phone and laptop, light and dark |
| O6 | Pietro's screen | Sam's share says "Paid back by Sam Park · Venmo · date · $20.00", the payment a link; Just unlink: Sam owes $20.00; linked and unlinked again, nothing is asked |
| O7 | Alex's and Sam's pages | Each payment says what it's linked to, with Unlink; Alex's Ticketmaster link comes off at once; Sam's asks, removes him from Pietro's, and the notice's Undo brings it back |
| O8 | Sam's Venmo made Income on its screen | Before saving, it says the link comes off and Sam's share of Pietro's is owed again, and that the payment put Sam on it; "Make it Income and remove Sam from Pietro's Pizzeria" does both in one change, nothing flagged as come loose |
| O9 | Transfer, then Keep it a Payback; Income, Make it Income: they still owe | Nothing changes; then only the link comes off and Sam owes $20.00 |
| O10 | Via Carota −$45.00 split with Sam, Sam's Venmo linked; made a Transfer; the split undone after the link; Ticketmaster (split, Alex's Venmo linked) made a Transfer on its screen | Before saving it says whose shares go and which payback comes loose; the entry reads "Transfer, Sam Park's $22.50 link came loose", shows on the Venmo's history naming Via Carota, and the person's page lists the loose payback with Relink it; Undo of the split lets the link go the same way, flagged and named, never left on a share that's gone |
| O11 | Sam's linked Venmo made a Refund | Asks first like Income; "Remove Sam from Pietro's Pizzeria, then pick the charge" carries on to the charge, and saving takes Sam off in the same change |
| O12 | Sam's share made by his Venmo, whose link goes some way other than Unlink (Income: they still owe) | The mark goes with the link: linked again, Unlink asks nothing |

**AA. Money sent to you, not counted yet** ([decision](decisions/2027-01-01_money_sent_not_counted.md))

| # | Case | Expected |
| --- | --- | --- |
| AA1 | Alex's +$90.00 saved paid back for $89.45, then the $0.55 linked, then that undone | Saved with $0.55 left, it's still in To review with its left; linking the rest takes it out; Undo brings it back, $0.55 left |
| AA2 | Keep it as income on a payment with $0.55 left, then Undo | Income is $0.55 more, once; the payment leaves Not linked, Alex's waiting money and To review; Undo restores income and all three |
| AA3 | The footer's Count it as income saved with the picks | One change, one history entry ("the $0.55 left is income"); income counts it once; one Undo takes back links and income |
| AA4 | "After Save, Alex owes you" with a purchase Alex owes $30.00 on picked for $31.00 and one Alex wasn't on for $4.00 | The footer's number (`owedPaid`) is what `personCard` says after saving: $30.00 less, not $35.00 |
| AA5 | Alex's page with two payments waiting, and more sent than owed | The heading adds every waiting payment ("$35.00 Alex sent isn't counted yet · 2 payments"); more than owed says by how much (`waitingSum`), never below nothing |
| AA6 | The footer's states | Something left: "$X left on the payment", Leave it ticked, or Count it as income; adds up: what Save does; a problem quiet, then an alert once Save was pressed; "After Save, Alex owes you" with the old amount struck through only when Save changes it |
| AA7 | Ben's case on the Link sheet, at phone and laptop size | Titled "What was Alex's $X for?" with where it came from; tick part, the footer says "$0.55 left on the payment" with Leave it, and Save saves in one tap and says what it did; Count it as income saves the rest as income; the old checkbox and "Count the $X left as income" row are gone |
| AA8 | Keep it as income from the row's screen and from To review's card | One tap, Saved with Undo; the row shows no "Not linked yet" after; Undo brings it back |
| AA9 | Keep it as income on a payment with nothing linked, and on one part linked | Nothing linked: it becomes Income, filed as income, like Income or a gift; part linked: its links stay, the rest counts as income; either way it leaves To review and Not linked |

**RU. Payee rules** ([decision](decisions/2027-01-01_payee_rules.md))

| # | Case | Expected |
| --- | --- | --- |
| RU1 | A Zelle to Greenpoint Mgmt, a Venmo from Sam Park, Kalshi, a cash dinner you added | Payees "Zelle to Greenpoint Mgmt", "Venmo from Sam Park", "Kalshi"; the row you added has none |
| RU2 | A Kalshi rule over "Kalshi", "  KALSHI " and "Kalshi payout"; a Zelle-to-Sam rule over a Zelle from Sam and a shop called Sam Park | Exact payee only, case and spaces aside: the first two, never "Kalshi payout"; only the Zelle to Sam |
| RU3 | A Kalshi you changed yourself, one a rule answers, a Lilia with neither | Yours first, then the rule, then the bank's category, then the as-is type; `changedByYou` true only on yours |
| RU4 | A rule on Chase College and one on any account; an Income rule over money out; a Refund rule | The account's own wins there; a type that doesn't fit the row's way isn't set; never a Refund |
| RU5 | A Transfer rule with No category over −$250.00 | Transfer, No category, just you, −$250.00: never a split |
| RU6 | A Venmo linked to Alex's share, under a Transfer rule | The rule leaves it: still a Payback, the link stands, check() finds nothing |
| RU7 | 2,000 random ledgers with random rules | A rule never overrides a change you made yourself |
| RU8 | 2,000 random ledgers, one rule deleted | Every row and every total exactly as without it |
| RU9 | 2,000 random ledgers with rules | Every money invariant holds; a rule moves only type and category |
| RU10 | The Dec 29 Kalshi made a Transfer, then "Every Kalshi payment" | The preview lists each, newest first, from → to; one entry "Kalshi, Type → Transfer, any account"; that payment joins the rule; nothing written on the rows; one Undo gives it back |
| RU11 | A Kalshi rule, then a new Kalshi on Jan 2 | To review drops by exactly the rule's rows; the new one is a Transfer "by rule" as it arrives |
| RU12 | A second Kalshi rule on any account; one on the card only | "You have a rule for Kalshi already: replace it?"; replaced with its before in the history; the card's beside it, winning there |
| RU13 | Not this time on a Kalshi the rule answered | Yours, as it was without the rule, back in To review; asked again, refused; Undo hands it back |
| RU14 | Delete the Kalshi rule, with one Kalshi you recategorized | Every other row exactly as before the rule; yours keeps what you set; Undo brings the rule back |
| RU15 | Edit the rule's account and category; edit it to the same; to nothing; a Refund rule | Before and after in the history; "Nothing changed"; "Pick a type or a category for the rule to set"; a Refund isn't a rule Tab knows |
| RU16 | Archive, then merge, the category a rule sets | Archive refused while the rule sets it; merged, the rule sets the one it went into |
| RU17 | A Venmo from Alex linked to his tickets share, under a Transfer rule for Venmos from Alex | The rule doesn't answer it: still a Payback |
| RU18 | Tap Transfer on the Dec 29 Kalshi (phone and laptop) | "Do this for every Kalshi payment?", 6 past payments, 2 you changed yourself stay, Only Chase Checking; Just this one keeps the one change; Every Kalshi payment: "Rule made · 5 Kalshi payments are now Transfers", "by rule" in Activity |
| RU19 | See them | "Kalshi → Transfer", "These 6 change now", 5 rows then "+ 1 more", the 2 you changed yourself and how; Apply goes back saying "Rule made", Undo takes it off |
| RU20 | A Kalshi the rule answered | To review's count drops by 2; the rule note, "Change it here and it's yours", "Type set to Transfer by your Kalshi rule"; Not this time: Spending, in To review again; Edit rule opens the rule and comes back |
| RU21 | Accounts & settings › Rules | Empty, then "Kalshi · Type → Transfer · Any account · 6 payments" |
| RU22 | The rule's page | Payee, account, type, category, "Applies to 6 payments" with the six; Save says Saved with Undo; Delete: its payments back, Undo brings it back |
