# Tab: final walk-through after tonight's merges (Jan 1, 2027)

**Setup.** Tab main at `40513c3` (#52), production build (`next build` + `next start`), Postgres 16 in Docker, on this computer. A new account signed up with a simulated passkey, then given a made-up two-year history: 2,892 bank rows from Jan 2025 to Dec 31, 2026 over 6 accounts (Chase Total Checking, Chase Savings, Chase Sapphire, Amex Gold, Citi Double Cash, and Venmo), 6 friends, 209 splits, 429 links, Venmo and Zelle both ways (some Venmos funded from Chase), card payments and savings transfers paired, 3 pending rows, and cash rows added by hand. "Connected" Dec 5, so Tab starts Nov 28 and To review held 44. I added two money-in rows partway through ("Zelle from SAM P PARK" and a Venmo from someone Tab didn't know, "Chris Wu"). Today was the real today: Fri, Jan 1, 2027, about 4:30am. I walked every flow as a first-time user at 390px and 1440px, in light and dark. All data is invented.

**Not checked:** Sync now, Connect a bank and Disconnect (no Plaid keys here), a pending row posting (needs a sync), passkey sign-in on a real phone, and Request on Venmo.

## Problems, worst first

### 1. "No category" is two different numbers, and Home shows both side by side (the number looks wrong)
- **What I did:** Home, Year, 2026.
- **What I saw:** BY CATEGORY says **No category $30,126.26**. Right under it, the nudge says **"4 payments ($2,476.09) need a category"**. Tapping the nudge opens Activity with the filter chip **No category**: 4 payments, $2,476.09. Tapping the No category line opens a different list: 51 payments, $30,126.26. Insights says the same $30,126.26 (36.3% of spend).
- **Why it's wrong:** the same words, "No category", lead to two lists that differ by $27,650. The nudge and its filter (`NO_CATEGORY` in `lib/tab/views.ts`, used by `needCategory` in `lib/server/screens/home.ts`) quietly leave out rows from before Tab. A user who filters Activity by No category for 2026 to clean it up sees 4 rows and thinks the other $27k is missing. This shows on Month too whenever the period starts before the start date (November: No category $2,500.51, no nudge).
- **Fix:** one meaning per word. The Activity filter called "No category" should list every uncategorized row in the period (older ones grey, "as the bank labeled it"), so it matches Home and Insights. Give the nudge's own list its own name and chip, such as "To sort · 4", and word the nudge to match. The cause here was rent: a Zelle to a landlord has no category two years running, and there's no way to say "file every Zelle to Greenpoint Mgmt as Rent". A per-payee rule would remove most of the $30k.

### 2. "Who is this?" hides your people: the only visible choice creates a duplicate person
- **What I did:** opened the To review card for "Zelle from SAM P PARK" +$60.00 (390px) and tapped the main button, **Who is this?**.
- **What I saw:** "From SAM P PARK, as the bank wrote it. Who is this?", an empty search box, and one choice: **Add "SAM P PARK" as a new person**. None of your six people show until you type. Typing "sam" brings up Sam Park, and from there the flow is great ("SAM P PARK is Sam Park", then his open shares).
- **Why it's wrong:** a first-time user takes the one visible button and gets a second, all-caps Sam. After that, Sam's balance is split across two people on People and Home.
- **Fix:** with the search empty, list your people (in split order, as the spend card does) above "Add as a new person", and title-case the suggested new name ("Sam P Park", which the card's own title already uses). Smaller detail on the same card: its avatar letter is "Z", from "Zelle from…".

### 3. On the 1st of a month, Insights compares a 4-hour month to a full one, and the two-year chart is empty
- **What I did:** opened Insights today, Jan 1.
- **What I saw:** "**$0.00**. **$6,751.69 less than December.** The biggest change: Food & drink, $3,096.27 less." Every category reads "$X less". YOUR SPEND, MONTH BY MONTH shows 2027 with no bars, "Average $0.00 a month over 1 month". Two years of history can't be seen until you page back a month. Year view is the same ("2027").
- **Why it's wrong:** it isn't a real comparison, and it's the first screen Ben sees today. Early in any month, every "less" is noise.
- **Fix:** compare month-to-date with the same days of last month ("$0.00 so far · Dec 1–1 was $X"), or open Insights on the last full month until the current one has data. Let the month chart show the last 12 months, not the calendar year. Smaller: the words say "Click a month" on a phone (should be "Tap"), and "Most of it: Food & drink, $199.87 less" appears when the whole change is only $195.77.

### 4. Saving from Home says the wrong number left
- **What I did:** answered one card (Just me · Next), went to Home, and pressed **Save** in the review bar. Reproduced twice.
- **What I saw:** "1 saved … **Keep reviewing · 34 left**", but To review then shows **33 to do**. The first time it said 35 when 34 were left. Saving from inside To review gave the right count.
- **Why it's wrong:** the count is off by one right after saving. It looks as if the save didn't take.
- **Fix:** work out "left" after the save, from the same count the To review tab shows, rather than from the count before it. Pin it with a test that saves through Home's Save link.

### 5. A friend's page at real size is a 7,000px flat list, and you can't see which shares are still open
- **What I did:** People → Sam Park (390px). Sam has 44 shares and about 60 payback pieces over two years.
- **What I saw:** one list, newest first, about 7,150px tall on a phone. Every piece of a payment is its own line ("Sam Park · Venmo · linked to Lilia", then "… linked to Airbnb"). A share that's fully paid says "settled" and a part-paid one says "$89.67 open", but a share nothing has been paid on says **neither** (Delta Dec 26, Dig Nov 25, Joe's Pizza Nov 21).
- **Why it's wrong:** "What does Sam still owe me for?" is the question this page exists to answer. Right now it means scrolling two years and knowing that no label means unpaid.
- **Fix:** put **Open** (the shares still owed, each with "$X open") first, and fold settled history under "Paid back · N" by month. Show one line per payment with its pieces under it. Every share gets a status: "$117.06 open", "$57.06 of $117.06 open" or "settled".

### 6. Names cut where they matter: the category on the review card, and Amex everywhere
- **At 390px:** the To review card's category pill shows "**Restaura…**" next to "bank's guess" (the text overflows its box). Light and dark, every Restaurants card. The card's date line cuts "American Express ··1008", and so do Activity's rows.
- **At 1440px:** Activity's Account column shows "**American E…**", although T13 says that column never cuts what fits. The test data only has short names (Chase, Venmo).
- **Why it's wrong:** the category is the one thing the card asks you to check.
- **Fix:** let the category take the width and wrap or drop "bank's guess" to a second line on a phone. Use a short account name ("Amex ··1008": a short form per institution, or the account's own name) in the one shared account-name function. Add a long institution to the e2e seed so T13 catches this.

### 7. Smaller things, each reproduced
- **Undo reads backwards on a merge.** I merged Bars into Restaurants, then pressed Undo. The toast and history said "**Undid: Merged: Restaurants → Bars**", which reads as if it merged the other way. `undoEntry` (`lib/labels/apply.ts`) swaps before and after under the original verb. Fix: "Undid: merged Bars into Restaurants" (keep the original words and prefix them), or "Bars is back (121 payments)".
- **A payback made Income still offers Link.** After "Make it Income and remove Priya from Cava" (which works well), the row still shows "Linked to · Link · Nothing linked yet". Hide Link on Income, or say what linking income does. The row also lands in No category ("The bank says: Transfer in"), not in Income.
- **One name, two spellings.** Activity shows "MTA*NYCT PAYGO" while To review's list shows "Mta*Nyct Paygo". The money-in card titles "Sam P Park" but offers to add "SAM P PARK". Use one display-name function everywhere.
- **People come in different orders.** The To review card orders faces by who you split with most (Morgan, Alex, Sam, Riley). Activity's Add sheet uses the order people were created (Alex, Sam, Jordan, Riley). Use split order in both.
- **Archiving a subcategory sends its bank words to No category by default** (Bars → "Move it to: No category"). Default to its parent (Food & drink).
- **A stray hairline on To review's sticky button bar at 1440px**, on its right and bottom edges, in light and dark (the `sticky bottom-0 … -mx-1` footer under "Just me · Next").
- **Paid me back · Link a transaction** lists every paycheck and interest payment under "Money in" when the friend has no unlinked payment of their own (two years of ACME PAYROLL). Show income last, or behind the search.

## Numbers: do they agree? (December 2026 and the year 2026)

Each number tapped through to what it opens and added up. All agree except #1 above.

| # | Number | Where | Taps through to | Adds up? |
|---|---|---|---|---|
| 1 | Your spend, Dec: $6,819.78 | Home | Activity: 101 payments, "Your spend … $6,819.78"; Insights Dec $6,819.78; the categories sum to $6,819.78 | ✓ |
| 2 | Total paid, Dec: $7,387.81 | Home | Activity: 101 rows, which I summed one by one to −$7,387.81 | ✓ |
| 3 | Paid for others, Dec: $568.03 | Home | Activity: 8 payments, $568.03 (= total paid − your spend) | ✓ |
| 4 | Pending, Dec: $134.02 | Home | 3 rows: $68.40 + $42.12 + $23.50 | ✓ |
| 5 | Food & drink, Dec: $3,164.36 | Home | Activity: 65 payments, $3,164.36; Insights Dec $3,164.36 | ✓ |
| 6 | Not linked yet: $216.56 · 5 | Home | Activity Not linked: 5 rows, "left" amounts summed to $216.56 | ✓ |
| 7 | Owed to you: $1,988.51 | Home | People: 6 friends summed to $1,988.51 | ✓ |
| 8 | Sam owes: $524.49 | People | Sam's page: $2,121.59 paid for − $1,597.10 paid back − $0 on me | ✓ |
| 9 | Your spend, 2026: $83,093.20 | Home Year / Insights Year | Insights' 12 month bars summed to $83,093.20; total paid − paid for others = $83,093.20 | ✓ |
| 10 | Food & drink, 2026: $38,026.86 | Insights | Its subcategories $24,969.28 + $7,855.20 + $3,406.62 + $1,795.76; its Dec bar = Home's $3,164.36 | ✓ |
| 11 | No category, 2026: $30,126.26 | Home / Insights | Its own list: 51 payments, $30,126.26 ✓; but the "need a category" nudge and Activity's "No category" filter: 4 payments, $2,476.09 | ✗ (#1) |

The save summaries were right too. After 10 cards: your spend $6,865.17 → $6,751.69 (−$45.39 Morgan's share, −$68.09 Priya's share of Cava) and owed $2,003.12 → $2,048.51. After linking SAM P PARK's $60 to Sam's Delta share: owed went down by exactly $60.

## Rough tonight, now works well
- **Drafts and one Save.** Answers wait as "N not saved yet". Close keeps them, and Home offers Resume or Save. The "What changed" summary shows the real before → after for your spend, owed to you and each person, and its math checked out.
- **Money in.** Nothing is pre-ticked by guess, pressing Link with nothing ticked says why right above the button, "Something else" reaches any purchase up to that day, a partial link says "$57.06 stays open", and once you say who sent it, Tab remembers the bank's spelling of the name.
- **Type changes explain their consequences.** Making a linked payback Income lists the share that becomes owed again and offers "remove Priya from Cava" or "they still owe". Changing a type and undoing it from History put the category back.
- **Unlink** is one tap, the money shows at the top as "Waiting to link $30.60 from Sam" with Link, and the balances move at once. **Paid another way** fills the amount from what you tick.
- **Every number opens exactly its rows,** with the total in Activity's header. Search ("Chipotle": 43 payments, with your spend and total paid) works over two years without lag.
- **Categories:** rename, merge (with its payment count and Undo) and archive (with where the bank's words go) are clear. A cash row you add explains why it isn't in your spend.
- **Accounts** groups by login with per-account counts that add up (2,894 bank rows).
- **Dark mode and the 1440px layouts** (Home's side panel, Activity's table and row panel, To review's list beside the card) looked finished. No sideways scroll on any page.
