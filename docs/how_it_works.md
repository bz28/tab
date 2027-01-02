# How Tab works

Tab pulls in your bank, card and Venmo rows. You label each one, split charges with friends, and link the money they send back. Tab then shows what things really cost you.

This page explains the words, the rules, the math, and every flow. All names and numbers here are made up. The friends are Alex, Sam and Jordan.

## Tab in one minute

The Home screen for one month looks like this:

| | |
| --- | --- |
| Month | December |
| Your spend | $2,340 |
| Total paid | $3,910 |
| Paid for others | $1,570 |
| To review | 3 |
| Owed to you (today) | $215 |

Below that is a bar of your spend by category (Restaurants, Travel, Groceries, Concerts, Other) and your latest rows:

| Row | Label | Amount |
| --- | --- | --- |
| Ticketmaster | split 3 | -$200 |
| Alex, Venmo | payback | +$150 |
| Whole Foods | just me | -$86.40 |

The app has four tabs at the bottom: Home, Activity, People, Accounts.

Every number on Home opens exactly what it adds up. Tap Your spend, Total paid, Paid for others or Pending and Activity lists the month's rows that add to that number, under a line saying which number it is: "Paid for others in December 2026: $230.00 · other people's shares of these payments". A category line, No category and Other do the same for your spend in them (Other lists the categories it groups). No category means one thing everywhere: every payment with no category in the period, the ones from before your start date too (grey, as the bank labeled them), the same list on Home, on Insights and in Activity's No category filter. The ones yours to sort, from your start date on, are **To sort**: Home's nudge ("To sort · 4 payments ($126.00) with no category yet → Sort") opens Activity's To sort chip ([decision](decisions/2027-01-01_one_no_category.md)). Home names its period as Activity's date chips do ("This month", "Last week", "This year"), with the dates under it ("December 2026"); a quarter or a month further back is its dates. Each row adds to a number by one definition, the same one the totals add up, so a list and its number can't drift apart ([decision](decisions/2026-12-31_home_numbers_open_their_rows.md)). On Home, everyone who owes you has **Remind** (a Venmo request filled in for you to check and send) once you've saved their Venmo username; for the rest, one quiet line under the list, **Add Venmo usernames to send reminders** ("Add Sam's Venmo username to send a reminder" when it's one person), opens the first of them's page with the username field open.

## Words

| Word | Means |
| --- | --- |
| **Row** (a transaction) | One transaction, exactly as your bank or Venmo sent it |
| **Share** | The part of a row that's one person's. Unsplit rows have one share: yours |
| **Your spend** | Your shares only. What things really cost you |
| **Total paid** | Everything that left your bank, card or Venmo for purchases: your spend + paid for others. Matches your statements; paybacks never change it |
| **Paid for others** | Other people's shares that you paid for |
| **Owed to you** | Paid for others, plus friends' shares of payments you added and what they owed before Tab, minus what's been paid back. A balance as of today, so it doesn't change when you look at a different month |
| **Paid back** | Money a friend returned: linked to their share, or marked "paid in cash" |
| **On me** | You decide a friend doesn't owe their share; it becomes your spend |
| **Link** | Attaching money that came in to the share(s) it pays back |
| **Payback** | Money in that's linked to shares, or waiting to be ("$X left") |
| **Transfer** ("between my accounts") | Money moving between your own accounts (a card payment, Venmo funded by Chase). Never counted |
| **Before Tab** | What someone owed you from before your start date in Tab. Their paybacks pay it off like a share |
| **Pending** | A charge your bank shows but hasn't finished. It counts now, marked Pending until the bank finishes it |
| **To review** | New rows waiting for you to check them |
| **To sort** | Payments with no category yet, from your start date on. Older ones stay as the bank labeled them |
| **"$X left"** | The part of a payment that isn't linked to any share yet |
| **Plaid** | The service that connects to your bank, read-only. Your bank password never reaches Tab |
| **Passkey** | Signing in with Face ID or Touch ID instead of a password |
| **Added by you** | A payment you added for money your bank won't show, like cash. It's there to split and link paybacks to; it's never in your spend, which counted the money when it left your bank |
| **Rule** | Sets the type or category of every payment with one payee, unless you changed that payment yourself |

Every row has one of five types: Spending, Income, Transfer, Payback, Refund.

In the app, each of these words has a small ⓘ next to it. Hover over it, or tap it on a phone, to see the one-line meaning from this table.

### Words for building Tab

These are not product words. They describe how Tab gets built.

| Word | Means |
| --- | --- |
| **PR** | One reviewable chunk of code. A **stack** is PRs built on top of each other |
| **CI** | Tests that run on GitHub automatically on every push. A **draft** PR runs only the affected ones |
| **Skeptic** | A fresh reviewer agent whose job is to prove a reported bug isn't real. Only bugs that survive get fixed |

## Tab in five ideas

These are the product in plain words. The engineering rules that keep them true (integer cents, one write path with history, shares always add up) are the five rules in [CLAUDE.md](../CLAUDE.md).

1. Bank and Venmo rows are stored exactly as they came in. They are never edited.
2. You add labels on top: a type (Spending, Income, Transfer, Payback, Refund), a category (Groceries and so on), and who it was for.
3. Money that comes in can be linked to what people owe you.
4. Your spend is your shares. Paid for others is their shares that you paid. Total paid is the two together. Owed to you is paid for others (and their shares of payments you added) minus what's been paid back.
5. The same money in two places counts once.

## The formulas

```
Total paid = Your spend + Paid for others

Owed to you (today) = Paid for others + their shares of payments you added + what they owed before Tab - Paid back    (all time)
```

### Worked example

| Row | Your spend | Total paid |
| --- | --- | --- |
| Whole Foods $86.40, just me | $86.40 | $86.40 |
| Tickets $200, your share $60 | $60 | $200 |
| $50 bought entirely for Alex | $0 | $50 |
| Card payment (between my accounts) | not counted | not counted |
| $40 refund on a $100 dinner split 50/50 | $50 becomes $30 | $100 becomes $60 |
| "On me" for Sam's $70 | goes up $70 | unchanged |
| Alex pays you back $70 | unchanged | unchanged |
| A $60 cash dinner you added, split 3 ways | unchanged | unchanged |

A few things to notice:

- A split changes your spend, not total paid. Total paid always matches your statements.
- A payback changes neither. It only lowers what's owed to you.
- "On me" moves a friend's share into your spend. Total paid stays the same, because the money already left your account.
- A payment you added counts in neither: its money counted when it left your bank (the ATM withdrawal). Friends' shares of it still count in what they owe you.

## Flow by flow

### Review

Every new row lands in To review. It is already labeled "just me" with the bank's category, mapped to Tab's starting categories (Coffee, Rides, Groceries and so on; [decision](decisions/2026-12-29_default_categories.md)). So it counts correctly even if you never touch it. Money that is only your own moving (a credit card payment, savings) starts as a Transfer and skips To review ([decision](decisions/2026-12-29_default_types.md)).

Home's bar says how many wait, about how long they'll take, and how many look like splits; Start (R on a laptop), or the phone's **To review** tab with its count (the phone's bar is Home · Activity · To review · People · Insights; Accounts & settings is the gear in Home's header), opens them **one card at a time**, oldest first ([decision](decisions/2026-12-30_review_cards.md)). Each card's line says its day first, then the account short ("Wed, Dec 2 · Chase ··4821"); one counter says how many are left; a card you skip waits after the rest for the sitting, marked Skipped; the faces keep one order, most split with first, from card to card; and More options for this payment comes back to To review ([decision](decisions/2026-12-31_review_card_layout.md)). Each card asks the real question:

- **Money out: "Who was this for?"** You, then the faces of the four people you split with most (and anyone ticked), with **See all N** for everyone, and under them **Find someone…**: type any part of a name (case and accents aside) and tap to tick, or **Add "Name" as a new person** when no one has it (on a laptop, / goes there and ↵ ticks the top match). The Split sheet has the same picker ([decision](decisions/2026-12-31_people_picker.md)). Tap a face and it splits evenly at once; tap an amount to set amounts by hand (they must add up to the charge: "Adds up to $96.00 ✓"). The main button says what it saves: **Just me · Next** or **Split 3 ways · Next**. Also: Not mine, Transfer, Category.
- **Money in: "Alex Chen paid you · Zelle", "Is Alex paying you back?"** Alex's open shares, newest first, none ticked: tick what it paid back and see what's left over. **Yes, link $78.00 · Next** (**Link · Next** until you tick one), or Something else, Income or a gift, Transfer, Refund. Money from no one Tab knows (a "Mobile deposit", a Venmo from someone new) asks **"What's this $500.00?"**; it's a Payback waiting to be linked, as Activity lists it, so the main button is **Who is this?**, with Income or a gift, Leave it unlinked · Next, Transfer and Refund beside it; the purchases show once you say who. The main button stays in view at the bottom of the screen, and pressed with something missing it says what right above it ([decision](decisions/2026-12-31_money_in_real_size.md), [decision](decisions/2026-12-31_money_in_finds_the_purchase.md)).
- **A tie or a pending pick** shows its own card ("Which one is the same money?") in the same line, and so does a pair whose amounts came to differ, or whose pending side never went through ("Still the same money?").

Who Tab suggests is worked out from what you already decided, the same way every time, and never saved until you press the button:

- A face is **pre-ticked** only when you split this same merchant with that person on 2 or more other rows, and on more than half of your rows there you've answered, and the card says so ("you split Lilia with them 3 of 4 times"). A place you mostly go alone isn't a split: three dinners at Sweetgreen with Jordan among ten salads alone don't tick him. A row still waiting in To review and still just you isn't counted against a split (you haven't answered it yet); one already split counts like any split. The other faces are ordered by how often, then how recently, you split with them ([decision](decisions/2026-12-31_review_cards_faster.md)).
- For money in, the sender is a name you told Tab they go by ("Sam P" is Sam Park), else the one person whose name is exactly the row's (Venmo names who paid). No match (a new name, two people named Alex Chen), and the card asks **Who is this?**. It never guesses ([decision](decisions/2026-12-31_sender_names.md)).

After each save a bar names the change ("Lilia split 3 ways · Alex and Sam owe $32.00 each") with **Undo** for 5 seconds (⌘Z too), which undoes that history entry. Close and Skip keep your place: coming back starts at the first card left, and skipped cards come round again at the end. Picking a category on a card saves it (that checks the row, so the card counts as done) and keeps the card on screen to say who it was for. At the end, **All caught up** says how many you reviewed, splits saved and paybacks linked.

```mermaid
flowchart LR
  H["Home: 18 to review · Start"] --> C["A card: who was this for?<br/>(or: is Alex paying you back?)"]
  C -->|"the main button saves, one history entry"| N["the next card<br/>+ Undo for 5 s"]
  C -->|"Skip"| E["the back of the line"]
  N --> C
  N -->|"none left"| D["All caught up"]
```

**Answers, then one Save.** Answering a card keeps your answer, **not saved yet**: nothing counts, Home's numbers don't move, and no history is written. Next, Back, Skip and jumping (the list beside the card on a laptop, the counter's sheet on a phone) move freely, and the answer is kept on the server, so you can carry on on another device. Until you review it, a payment counts as yours in the bank's category; your answers change the numbers when you save. From the first answer the card's header has **Save N**: one tap saves every answer ready (so do Save on the app-wide bar, Home's bar and a person's page), and what it saved is the confirmation: "26 saved", what changed, every answer, **Undo** (all of them back, not saved yet) and **Keep reviewing**. When every card is answered, **Ready to save** lists each answer with its payment's amount and day ("Jordan Lee −$30.00 · Dec 11 → just you") and what saving changes ("Your spend in December $545.15 → $485.15 · Alex owes you $80.00 → $0.00"), with the same one-tap Save stuck to the bottom of a phone's screen; tap a line to change it or Discard it ([decision](decisions/2026-12-31_one_save.md)). Each one is in its payment's history too. If a payment changes underneath (the bank's new amount, or you changed it on its own screen), its card asks you to look again; Tab never changes an answer by itself ([decision](decisions/2026-12-31_review_drafts.md)).

**Never invisible.** While any answer waits, every screen says so ([decision](decisions/2026-12-31_unsaved_answers.md)): a bar "13 answers not saved yet · **Save**" above the tabs on a phone and at the top of the screen on a laptop (not on To review, which says it in its header, nor on Home, whose review bar leads with "13 not saved yet · 17 to do" with **Save** and **Resume**), "13 not saved" under To review in the laptop's sidebar, a tag on the payment in Activity ("Not saved yet: split 2 with Jordan (you $24.00 · Jordan $24.00)"), the payment's own screen ("You answered: … Not saved yet", with **Save** for just this one and **Discard**), and a person's page ("2 answers about Alex not saved yet · Save"). Every number stays what's saved: Save is the only way an answer counts. Close with answers waiting lands on Home, where the bar shows them.

```mermaid
flowchart LR
  C["A card"] -->|"Next"| D["Not saved yet<br/>(counts nowhere; said on every screen)"]
  D -->|"Back, jump"| C
  D -->|"Save N (header, bar, Home, a person)"| W["The write path, one batch<br/>one history entry per card"]
  D --> S["Ready to save<br/>each answer with amount and day, what changes"]
  S -->|"Save N"| W
  S -->|"tap a line: change or Discard"| C
  W --> K["N saved: what changed, every answer<br/>Undo · Keep reviewing"]
  K -->|"Undo"| D
  D -->|"row changed underneath"| L["Look again"]
  L -->|"Next"| D
```

Activity stays the place to browse and fix anything: a row's own screen, Split, Link. It lists every payment, the half of a paired transfer included (tagged with where its money counts, "counted in Venmo", and out of every total). Transfers that pair up on their own skip To review.

### Finding a payment in Activity

Activity lists every payment a month at a time, newest first. Each month has a header that stays at the top as you scroll, with what you spent that month ("December 2026 · your spend $545.15", the same as Home's December); tap it to jump to any other month. The header over the list says what it shows: "“uber” · Last month · 4 payments · Nov 3 – Nov 28".

- **Dates** (the chip beside the views, or Filters): Any time, This week, Last week, Last 30 days (today and the 29 days before), This month, Last month, This year, Last year, or any two days. The weeks, months and years are Home's own periods: Home's This week and Activity's are the same Sunday to Saturday. On Home, switching Week, Month, Quarter or Year keeps you around today: from this month, Week is this week (never the month's first week) and Month from this quarter or year is this month; from a period gone by, it's that period's last part ([decision](decisions/2026-12-31_periods_around_today.md)). Change the dates and the list says it's finding them until they're here, never showing the last list under the new dates.
- **Status** (the chips over the list, or Filters): All, **To review** (waiting in To review), **Split** (someone else has a share of it) and **Not linked** (money in with "$X left"). Transfers are a type, under Filters' Type.
- **Amount** (Filters): **At least** $50.00, or **Exactly** $47.00, either way the money went, so "exactly 47" finds Sean's +$47.00 and a −$47.00 dinner alike.
- **Order** (Filters): **Newest first**, in months and days, or **Biggest first**, only when you pick it: one list, each row with its own date, and a chip that puts it back in date order. Tab never reorders anything by itself.
- **Every date says its year when it isn't this one**: "Tue, Jan 14, 2025", on every screen. **Every count has its commas**: "2,491 payments".
- **Each row says what it is once**: its category, with its type only where the category doesn't already say it ("Refund · Bars", "Income · Gifts", but just "Income" for income filed under Income, never "Income · Income"), then its account as the bank and last four ("Chase ··4821"; "Venmo"), then who it's split with. On a phone the category comes first and stays whole; the account gives way.
- **Split rows say who**: "with Alex, Sam". Filter by Alex and each row says "Alex's share $70.00".
- **On a laptop** the list is a table (Date, Name, Category, People, Amount, and Account once the table itself is wide enough, as it is at 1440px); it takes all the width beside the row panel. Click a row and all of it opens beside the list, to change right there. **Open** opens its own screen ([decision](decisions/2026-12-31_activity_you_can_find_things_in.md), [sizes and filters](decisions/2026-12-31_activity_at_real_size.md)).

### Split, and remove someone

You split a $200 Ticketmaster charge four ways: you, Alex, Sam and Jordan. Each share is $50.

Then you remove Jordan. His $50 is spread evenly over everyone left, you included. An even split stays even:

| Person | Before | After removing Jordan |
| --- | --- | --- |
| You | $50 | $66.67 |
| Alex | $50 | $66.67 |
| Sam | $50 | $66.66 |
| Jordan | $50 | removed |
| **Total** | **$200** | **$200** |

Shares always add up to the row, to the cent. The odd cent goes to you first (you paid it). A custom split works the same way: with you $100, Alex $60 and Sam $40, removing Sam gives you $120 and Alex $80 ([decision](decisions/2026-12-31_editing_a_row.md)).

If Jordan had already paid you back, his payment comes loose. It waits for you to link it again. No total changes on its own.

Split modes:

- **Even**: split to the cent.
- **Custom amounts**: start from the amounts on screen (switching from Even keeps the even amounts). You type everyone else's; **you take whatever is left**, so they always add up. Type your own and that stops: then it says what's **left to place** ("$30.00 left to place"), with **Put it on me** to take it yourself in one tap, or how far over the shares go. The Split sheet and the review card's amounts are the same piece (`customSplit` in `lib/labels/custom-split.ts`, on the ledger's `restOnMe` and `leftToPlace`). Taking someone out says where their share goes before you save ("Sam Park's $40.00 spreads to Alex Chen and you, $20.00 each."), read off the split the save itself leaves (`sharesWithout`).
- **Just me**: the whole row is yours.
- **Not mine**: bought entirely for someone else. Your share is $0.

### Link money in

You can start from either side. Both make the same kind of link.

- **From what they owe.** Alex owes $66.67. Tap "Link a payment" and pick money in from any account: a Venmo from Alex for +$150, a Chase Zelle for +$40, a Chase deposit for +$500. If you pick the $150 Venmo, $83.33 is left for his other shares. On Alex's page, **Paid me back · Link a transaction** lists **Alex's payments** first (his own name, a name he goes by, or already linked to him), then **Other money in**, each newest first, and links the one you tap to his oldest open shares.
- **From the money in.** The To review card reads who sent it. If they owe you something, it asks "Is Alex paying you back?" with their open shares, newest first, none ticked ("Something else" goes on to the question below). No one said yet: "What's this $500.00?", **Who is this?** first, and no list until you say who sent it ([decision](decisions/2026-12-31_money_in_real_size.md)). Otherwise, and always on the Link sheet (from a row, a person or a share, with nothing picked for anyone until you tap), it asks **"What did Sean pay you back for?"**: **Sean's open shares** first (what he owed before Tab, and every share he still owes, newest first), then **What Sean owed before Tab** when nothing from before Tab is open (ticking it adds that much, paid by this payment, in the same save), then every purchase you made up to the day the money came in, newest first, all history, 25 at a time (**Show 25 more**, fewer at the end), with a filter by name; purchases after that day fold under **Later purchases** ([decision](decisions/2026-12-31_money_in_finds_the_purchase.md)). A share still drafted in To review shows there too, marked **Drafted in To review**: on a card, linking to it is a draft as well, and Save saves the split first, then the payback; anywhere else (the Link sheet, a person's Paid me back) it says the split isn't saved yet and offers **Open in To review**, never a link to a share that doesn't exist yet. Link on the screen of money in opens its To review card when that card is its payback card (a match to pick, or a pending pick, opens the Link sheet), so drafts compose in one place ([decision](decisions/2026-12-31_drafted_shares.md)). No ranking, no guessing. Who sent it decides whose debts are shown; change it and the list follows. Tap one and the payment goes to it: what Sean owes on it, or else your part of it, up to the payment. Tap several and change any amount; Save waits until they add up ("Adds up to $47.00 ✓"), unless you choose to leave the rest on the payment as "$X left". The other answers are one tap: **Income or a gift** (not a payback), **Transfer** (your own money), **Refund** (then tap the purchase it refunds).

A purchase with a refund can pay what someone already owes on it, but no more: a refund shrinks every share in proportion, so a share is grown there only from the purchase's own screen.

Saving a purchase is one change, with one Undo: Sean gets a share of the purchase (taken out of yours; what he already owes on it is paid first), and the payment is linked to that share. Someone Tab doesn't know yet is added to People by name in the same change.

**Worked example.** Island Grind −$173.65 on your card. Sean Venmos you +$47 with the note "coffee run ☕". The card reads "Sean Diaz", the note shown small. Sean owes nothing, so it asks "What did Sean pay you back for?". Tap Island Grind: $47.00, "Adds up to $47.00 ✓". Save: Sean is added to People, his share of Island Grind is $47.00, linked; your spend on it is $126.65 and Sean is settled.

### Undo a link

A link comes off from wherever it shows, with **Unlink** right there, no sheet: on a payment's screen, **Linked to** lists each link as a line (the purchase, whose share, how much); on a purchase's screen, each share says what paid it back ("Paid back by Sam Park · Venmo · Tue, Dec 22 · $20.00"); on a person's page, each payment from them is one line with what it's linked to under it; and on the Link and share sheets. It saves at once, with **Undo**, and the balances go back exactly.

A link made by **"What did Sam pay you back for?"** also put Sam on the purchase, and Tab records that on Sam's share (which payment made it), so it knows, never guesses. Unlinking that one asks first: "This payment put Sam on Pietro's Pizzeria. Was Sam in it?"

- **Sam wasn't in this: remove Sam from Pietro's Pizzeria too.** One change unlinks it and takes Sam's share off. What comes back goes where it came from: your part, on a split you set by amount (the payback took it out of yours, so Alex, who was on it all along, never pays more); an even split re-splits evenly among everyone left. Anything else that had paid Sam's share comes loose, to link again.
- **Just unlink.** The share stays and Sam owes it again; it's simply Sam's now, so unlinking it later asks nothing.

Either is one change with one Undo. The record stays with Sam's share while he's on the purchase, whatever else changes on it (someone added, an amount changed, the charge posting); a payment that posts keeps it too.

**Changing a type that takes something away** says what first, worked out by the same planning step that saves it, and does it all in one change with one Undo. A split purchase made a Transfer: "Making it a transfer means nobody owes you for Ticketmaster: Alex Chen's $70.00 and Sam Park's $70.00 shares go. What paid them back comes loose, to link again: Alex Chen · Alex Chen $70.00". A linked payment made Income, a Transfer or a Refund: "Making it Income takes its link off. That share is owed again: Sam Park · Pietro's Pizzeria $20.00", and if the payment put someone on a purchase, the same question: **Make it Income and remove Sam from Pietro's Pizzeria**, or **Make it Income: they still owe** (a Refund carries the answer on to picking its charge), or keep it as it was. On the Link sheet, what's left can be kept as income (Keep it, or the footer's Count it as income), and its type is changed on its own screen, which asks. Money left on a payment stays in To review until it's all linked or kept ([decision](decisions/2027-01-01_money_sent_not_counted.md)).

**What came loose is never silent.** One step, the same for a split, just me, a new type, a refund, deleting a payment you added and Undo, lets go of any payback a share no longer holds (the share went, or got smaller), flags it on the payment with **Relink it** and **It's handled**, and names it in the history: "Type: Spending → Transfer, Alex Chen's $70.00 link came loose". That entry shows on every row it touched, naming the row it was made on ("Ticketmaster · Type: …" on Alex's Venmo), and the person's page lists the loose payback too ("Alex Chen's $70.00 payback is no longer linked: the share it paid (Ticketmaster) changed"), so a balance that changed under a payment is always explained. Undo that would leave a payback on a version of a payment that's gone is still refused until the newer change is undone.

Inside To review, before Save, nothing is linked yet: an unsaved link shows as Not saved yet, and you change the answer on its card ([decision](decisions/2026-12-31_undoing_a_link.md)).

**Worked example.** Pietro's Pizzeria −$60.00, just you. Sam Venmos +$20.00; "What did Sam pay you back for?" Pietro's, $20.00: you $40.00, Sam $20.00, linked. Sam says he wasn't there. On the Venmo's screen, Linked to · Pietro's Pizzeria · Sam Park's share · $20.00 · Unlink · "Sam wasn't in this": Pietro's is yours again at $60.00, and the Venmo has "$20.00 left" to link or count as income.

**Who sent it** is read from the row's name, one way for every screen: a Venmo row's name holds its note (`Sean Diaz "coffee run ☕"`), so the person is the text before the first ` "` and the note is what's quoted; a bank's Zelle row names the person in its words ("Zelle from Alex Chen"). The match is a name you told Tab they go by, else their exact name (case and spaces aside); nothing fuzzy, and two people with that name, Tab asks.

**Who is this?** On the money-in card and the Link sheet, the sender shows as the bank names them. Tab knows them: "Sam P is Sam Park · Change" (or "From Sam Park" for their own name). It doesn't: "From Sam P, as the bank names them. Who is this?", a search with every one of your people listed under it before you type (in the faces' order: the people you split with most first), and last **Add "Sam P" as a new person** (type another name first to add them by it). A sender the bank shouts reads as a person writes it, the same on every screen: "SAM P PARK" is "Sam P Park" in the card's title and in Add. A merchant's name is never re-cased: it's Plaid's merchant name when it sends one, else the bank's own text ("AMC", "CVS"). Saving the payback (Save, for an answer in To review) remembers that "Sam P" is Sam Park, in the same change, with its Undo; the next payment from "Sam P" is his by itself. One person per name: pick someone else for it and the name moves. A person's page lists the names they go by, each with Remove. Everywhere else the name shows who it is: "Sam P → Sam Park" in Activity and on the review card, either way the money went, and "Sam P is Sam Park" on its screen. A bank's own words ("Mobile deposit") are never remembered or offered as a person ([decision](decisions/2026-12-31_sender_names.md)).

Any money in counts: Venmo, Zelle, a deposit.

```mermaid
flowchart LR
  subgraph owe ["From what they owe"]
    A["Alex owes $66.67"] --> B["Pick money in<br/>from any account"]
  end
  subgraph moneyin ["From the money in"]
    C["Venmo, Sean, +$47"] --> D{"Sean owes<br/>something?"}
    D -- yes --> E["Is Sean paying you back?<br/>his shares, newest first,<br/>none ticked"]
    D -- no --> F["What did Sean pay you back for?<br/>up to the payment's day, newest first;<br/>later ones folded"]
    F --> G["Sean's share of it, linked<br/>(one change)"]
  end
  B --> L["Linked"]
  E --> L
  G --> L
```

#### When the amounts don't match

| Case | Example | What happens |
| --- | --- | --- |
| Payment is bigger | +$160 in, $150 owed | The row gets a "$10 left" badge, and a filter finds it. Link the $10 later, or set it to Income. It is never counted as spend or income on its own. |
| Payment is smaller | +$40 in, $70 owed | A partial payback. They still owe $30. |
| Linking more than came in | $160 picked, +$150 in | Save waits until you lower an amount ("$10 over"). A payment can't cover more than itself. |

#### Alex pays for Sam

Alex Venmos you $133.33 with the note "me + sam". You link it to two shares: Alex's $66.67 and Sam's $66.66.

Each link clears the share it's attached to, whoever sent the money. So both Alex and Sam show settled. What Sam owes Alex is between them. Tab only tracks what people owe you.

```mermaid
flowchart LR
  A["Alex, Venmo<br/>+$133.33<br/>'me + sam'"] --> B["Alex's share $66.67"]
  A --> C["Sam's share $66.66"]
  B --> D["Alex settled"]
  C --> E["Sam settled"]
```

#### Every amount is editable

Say Alex only sends $100 for both. Tab fills the shares in the order you tick them:

| Share | Owed | Filled |
| --- | --- | --- |
| Alex | $66.67 | $66.67 |
| Sam | $66.66 | $33.33 |

You can change any amount. Whatever isn't covered stays owed. Here, Sam still owes $33.33.

#### Other ways a share ends

On a purchase's screen, each open share shows **Paid in cash** and **On me** as buttons (each saves at once, with Undo), and **Link a payment**, which opens their share. A share says how it ended: "Paid back $20.00 · owes $20.00", "$40.00 on me". On me is never "paid back", and never listed with the links.

- **Paid in cash**: the share is settled. There's nothing to link.
- **Paid back another way**: on a person's page, Paid me back · **Another way**, with **How**: Cash, Zelle, or Other (in your words: Apple Cash, a check). An amount, a day and a note; the amount starts at what they owe you now, or at what the shares you tick have open. It covers their oldest open shares first, or the ones you tick, as cash settlements of one payment, and shows in their history as "Paid in cash · $20.00 · Dec 30 · at the bar". You can edit it or remove it, and Undo puts it back. A Zelle or Venmo they sent shows up as a bank row: link that instead.
- **On me**: their share becomes yours, so your spend goes up. From a person's page, **I covered it** does this for what they owe in one go: "You're covering Sam", an amount that starts at what they owe on purchases, over their oldest shares first or the ones you tick (the same rule as Another way), and "$50.00 moves into your spend · Sam owes you $50.00 after" before you save. One Save, one Undo. What they owed before Tab can't be on you (it has no purchase to count in your spend), so it stays.
- **Leave it open**: it stays in what's owed to you.

### Rules: one payee, every payment

Rent goes to the same landlord by Zelle every month; a prediction market's deposits and payouts are your own money moving. Change one payment's type or category on its screen and Tab asks **"Do this for every Kalshi payment?"**: how many past payments it would change, **and every new Kalshi payment from now on**, **Only Chase Checking ··0193** to keep it to that account, **Every Kalshi payment** or **Just this one**. **See them** lists each payment that changes ("Dec 29 · Spending → Transfer") and the ones you changed yourself, which **stay as they are**. Made, it says "Rule made · 6 Kalshi payments are now Transfers", with Undo, and each row it answers says **by rule** ([decision](decisions/2027-01-01_payee_rules.md)).

- **A rule is one exact payee**: the merchant as the row is called, or the person a Zelle or Venmo is with, and which way ("Zelle to Greenpoint Mgmt" is not "Zelle from Greenpoint Mgmt"). Never a guess: "Kalshi payout" is another payee. It sets a type, a category, or both; never a split, never a refund.
- **Your own change always wins.** A rule answers only payments you haven't changed yourself, and never one money is linked from or to. Change a payment a rule answered and it's yours from then on.
- **It's worked out as payments are read**, never written on them: a new Kalshi payment is a Transfer the moment it arrives and skips To review (unless something else still waits on it there, like money left to link); edit or delete the rule and every payment it answered follows at once, back to exactly what it would be without it.
- **A new payment a rule answered** says so on its screen: **Edit rule**, or **Not this time**, which makes that one payment yours, as the bank had it, and asks you about it like any payment.
- **Rules**, under Accounts & settings, lists each rule, what it sets, where, and how many payments it answers. A rule's page changes its account, type and category, lists its payments, and deletes it; every change says so, with Undo. One rule per payee per account: making a second asks to replace the first.

### Paying someone back (phase 1 version)

You Venmo Jordan $30 with the note "groceries". Just label it: type Spending, category Groceries, "just me". Home shows Groceries up $30.

```mermaid
flowchart LR
  A["Venmo to Jordan<br/>-$30 'groceries'"] --> B["Spending, Groceries<br/>just me"]
  B --> C["Home: Groceries +$30"]
```

Tracking "I owe Jordan" before you pay comes in a later phase.

### Money your bank won't show (+ Add)

You pay $60 cash for dinner with Alex and Sam. Your bank only shows the ATM withdrawal, −$200 a week before, already your spend. **+ Add** on Activity (and beside Home's month on a laptop) adds the dinner: Money out, $60.00, Dec 12, "Dinner at Lupa", paid with Cash (or Other, in your words), and a category if you like. It opens on its own screen, "Added by you · Cash", ready to split.

```mermaid
flowchart LR
  A["ATM −$200<br/>(bank row)"] --> S["Your spend $200"]
  D["+ Add: Dinner at Lupa −$60<br/>Cash, split 3 ways"] --> O["Alex and Sam owe $20 each"]
  D -. "never" .-> S
  V["Alex's Venmo +$20"] -->|"link"| O
```

- **It counts nowhere in your spend or total paid** (option A): the money counted when it left your bank. Split it and friends' shares count toward what they owe you; your own share adds nothing; On me only changes what they owe. Money in you add can be linked to what someone owes, like any money in, or be Income.
- **Only payments you added can be changed or deleted.** Change opens the same sheet; the change is the payment's next version, with its split, links and note carried over (an even split re-splits), and its history keeps every step. Delete asks once, then takes its split off with it; paybacks linked to it come loose on the money they came from, so you see what to relink. Undo brings back exactly what was there; if something it relied on changed since (someone on its split removed), its screen says so and offers **Add it again**, with its amount, day, name and how you paid filled in.
- **It's for money your bank won't show.** A card or Venmo payment comes in on its own; adding it too would count it twice.
- It's only ever Spending, Income or a Payback: never a transfer or a refund, and never paired as the same money as a bank row ([decision](decisions/2026-12-31_rows_you_add.md)).

### Same money, counted once

You Venmo Sam $32 for sushi, paid from Chase. Two rows arrive:

| Row | Amount | What Tab does |
| --- | --- | --- |
| Venmo to Sam, "from Chase" | -$32 | Counts |
| Chase, VENMO PAYMENT | -$32 | Transfer, hidden |

The $32 is counted once. The same applies to card payments, to Venmo transfers to your bank, and to money you move between two of your own banks (Chase to Citi, checking to savings: both filed by the bank as transfers, neither a Zelle or another person's app).

Tab pairs two rows only when exactly one candidate fits:

- the same amount,
- a bank row whose name says Venmo, in the account Venmo names (when Venmo names one; "Venmo balance" means no bank row),
- within 3 days.

A pending row pairs the same way, so a Venmo whose bank side is still pending counts once from the start; the pair moves to the posted row. If the bank drops one side of a pair, the pair comes apart at that sync and the other side counts on its own (or pairs with the row the bank sent in its place); a pair you made by hand on a pending row stays, and moves to the row it posts as. If that row never posts, then 7 days after the bank dropped it the side still here asks "Still the same money?": **Keep paired** (it stays paired, and the side still here is the one that counts; when the dropped side was the one counting, the sync hands its type and split to the side still here at once, so no number moves while it waits) or **Not the same money**. If a posted row it could have become is here, the pending rule carries it there, or the pending pick asks which, both counting and marked "counts twice" until you pick ([decision](decisions/2027-01-01_dropped_pending_pairs.md)). If one side of a pair comes back at another amount (a fee, a tip), the pair stays and To review asks "Still the same money?" with both amounts: **Keep paired** or **Not the same money** ([decision](decisions/2026-12-31_pair_amounts_differ.md)).

If two rows could match, Tab doesn't guess. It shows the candidates and you pick one, or neither. Unpair a pair (or pick neither) and Tab never pairs those two again on its own. The exact rules: [transfer pairing](pairing.md).

On a paired row, **Same money** shows the other row, and **Not the same money: unpair**. The hidden side says where its money counts: "Same money as Venmo −$56.30 · counted there" (in Activity, tagged "counted in Venmo"); when both sides are transfers, "· both between your accounts"; and while the other side is a pending charge the bank dropped (a pair kept until its posted row comes), "· waiting for it to post" ("waiting to post" in Activity). A type the pair can't keep (any type but Transfer on the hidden row, or on either side of money between your accounts) says it's paired first, and **Unpair and make it Spending** does both in one change (one Undo); the counted side of the same payment seen twice (the Venmo beside the bank row that funded it) takes any type and stays paired. A transfer that isn't paired has **Same money as…**: a plain list of rows of the same amount within 10 days, newest first, and the one you tap is paired with it. Both going the same way, the transfer you started from is the copy and is hidden, so the other counts as what it is; opposite ways, both are transfers (the bank's row beside a Venmo is hidden, else the side the money left). Tab never hides a row that counts behind one that doesn't.

```mermaid
flowchart LR
  A["Venmo to Sam -$32"] --> C{"Exactly one<br/>bank row fits?"}
  B["Chase VENMO PAYMENT -$32"] --> C
  C -- yes --> D["Paired: Venmo counts,<br/>Chase row hidden as transfer"]
  C -- "no, two fit" --> E["You pick one"]
```

### Pending and tips

You split a $40 dinner at Lilia with one friend. The bank shows it as pending. One to three days later, the bank swaps it for a posted row of $48, with the tip.

| Step | Row | Labels |
| --- | --- | --- |
| Charge | Lilia -$40, pending | split 2 |
| 1 to 3 days later | Lilia -$48, with tip | (new row from the bank) |
| Tab carries labels over | Lilia -$48 | split 2, $24 each |

Tab moves your labels to the new row:

- The bank usually says which pending row it replaced.
- If not, a fixed rule finds the one match.
- If two pending rows could have become it, To review shows a card with both and you pick; that row's labels move over (with history, so Undo works), or tap Neither and the posted row keeps its own.

Even splits re-split. Custom splits get the tip spread in proportion, for you to confirm.

Pending charges count toward your spend, marked "pending".

### When the bank drops a row

Sometimes the bank drops a row and never sends it again: a pending charge that never posts, or a Zelle that was reversed. A dropped row counts nowhere, and neither does a payback that goes through it ([decision](decisions/2026-12-31_dropped_rows_and_paybacks.md)):

| What the bank dropped | Sam's balance | The payment | Flagged on |
| --- | --- | --- | --- |
| The $60 dinner Sam's $30 Zelle was linked to | $0 (he owed nothing on a dinner that never posted) | $30 not linked yet | The Zelle, and Sam's page: "The bank dropped Made-up Bistro: relink Sam Park's $30.00" |
| Sam's $30 Zelle | $30 again | gone | The dinner, and Sam's page: "…so Sam Park's $30.00 on Made-up Bistro isn't paid back now" |

Each flag offers **Relink it** (the payment's Link sheet, or the share, to link other money) and **It's handled** (takes the old link off; no number moves). If the dropped pending charge does post under a new id, the link moves with its labels and counts again; if you linked that money somewhere else in the meantime, your newer link stands and the old one comes loose.

### Before Tab

Your start date is 7 days before you first connect. Your last week goes through To review like new rows, so you can try Tab right away (a one-time note at the top of To review says so). Rows from before the start date are kept as the bank labeled them ([decision](decisions/2026-12-29_start_date.md)).

| Before your start date | From it on |
| --- | --- |
| As the bank labeled it | Reviewed in Tab |

Older rows you never touched:

- keep the type the bank's words give them, from the one table every row uses ([decision](decisions/2026-12-30_before_your_start_date.md)): money out is Spending, or a Transfer for your own money moving; paychecks and winnings are Income; card payments, loan credits and cash advances coming in are Transfers; money back from a merchant is a Refund. Money in that could be a friend (a Zelle, anything into Venmo, no words) is quiet before your start date: Income where the bank says INCOME, else a Transfer. From the start date on, it's a Payback that asks. So nothing old is "$X left" or Not linked yet,
- never ask anything of you: not in To review, not in To sort, and a transfer tie among them waits on the row, for when you open it,
- are shown grey, with a note on each screen that shows them,
- can still be opened and edited. Edit one (a type, a category, a split, a link) and it's a row like any other. Old money in that could be a friend can still be linked by hand while it keeps its quiet type, whatever else you changed on it (a category, a Transfer you picked): it's offered when you pick a payment for a share.

So an old month's totals are the bank's: purchases (a Venmo to a friend too) less merchant refunds by category, the bank's income, card payments, loan credits and cash advances nowhere.

```mermaid
flowchart LR
  R[Untouched money in] --> P{"Could be a person?<br/>(Zelle, any Venmo, no words)"}
  P -- no --> K["The table's type on any date<br/>Income, Transfer or Refund"]
  P -- yes --> D{Bought before your start date?}
  D -- yes --> B["Could be a person: quiet<br/>(Income or Transfer)"]
  D -- no --> T["Could be a person: Payback<br/>(asks in To review)"]
  E[You edit it] --> L[Your labels win, either side]
```

Transfers are still paired, so old months don't count anything twice. Debts from before Tab go in as a starting balance on that person.

### Where each action shows up

| Action | Activity | People | Home |
| --- | --- | --- | --- |
| Just me on a card (nothing to change) | leaves To review | no change | no change |
| Category | badge | no change | category moves |
| Split | "split 3" | owes you goes up | your share only |
| Remove person | re-split | share spreads | your share up |
| Link | "payback" | owes you goes down | owed to you down |
| Paid in cash | no change | owes you goes down | owed to you down |
| On me | no change | owes you goes down | owed down, your spend up |
| Transfer | hidden | no change | not counted |
| + Add (cash), split | "Added by you · Cash", "split 3" | owes you goes up | no change |

### Each person

Each person has a card. Here is Alex's:

| | |
| --- | --- |
| Paid for Alex (all time) | $1,145 |
| Paid back | $1,080 |
| On me | $95 (now your spend) |
| Owes you today | $65 |

The math: $1,145 - $1,080 = $65 owed.

The $95 on me is shown for interest. It's already in your spend, not in paid for Alex.

Below the card, first **Open**: what Alex still owes you for, newest first, each share saying where it stands ("$117.06 open", or "$57.06 of $117.06 open" once something paid part of it), with any payback of his that came loose. Then **Paid back · N**, folded: everything settled, by month, one line per payment from him with the purchases it paid under it (each with **Unlink**), and each settled share saying "settled". Each one can be tapped ([decision](decisions/2027-01-01_walkthrough_fixes_a.md)).

On the page:

- **Waiting to link**, at the top: their money in that isn't linked yet (a payment Tab knows is theirs, by their name or a name they go by, with "$X left"), newest first: "$83.40 from Sam, Dec 28 · Venmo" with **Link**. Nothing waiting, nothing shown.
- **I covered it**, beside Paid me back: some or all of what they owe is on you (see "Other ways a share ends"). Shown while they owe something on a purchase.
- **Paid me back**: Link a transaction, or Another way (see "Other ways a share ends"). Link a transaction lists their payments first, then other money in, then money you said is Income last (so two years of paychecks never bury a payback). Linking from here says what it linked: "Linked $83.40 from Sam".
- **Add what they owed before Tab**: a starting balance, dated your start date. Paybacks pay it off like a share.
- **Rename**.
- **Venmo username** ("Add Venmo username" until you save one): typed with or without the @; letters, numbers, - and _, 5 to 30 of them. It's what Remind and "Request $X on Venmo" fill in. Saving it empty removes it; Undo puts it back.
- **Remove**: only for someone nothing in Tab mentions (no share, starting balance or payment), so no history is lost. Undo brings them back.

**+ Add person** on People adds someone by name, and if you like what they already owe you ("they already owe you $42.50", a starting balance), in one change. They show as a face on money-out cards right away. People lists everyone, most owed first (the same order as Home): $0 reads "settled" for someone who paid you back, and "nothing yet" for someone who never owed you anything.

### Screens

```mermaid
flowchart TD
  Home --> Activity
  Home --> Insights
  Home --> People
  Home --> Accounts
  Insights --> Category["A category: its spend, Rename · Color · Merge · Archive"]
  Insights --> Categories
  Insights --> Activity
  Category --> Activity
  Activity --> Transaction
  Activity --> Add["+ Add a payment"]
  Add --> Transaction
  People --> Person
  Accounts --> Categories
  Transaction --> Split
  Transaction --> Link
  Transaction --> Share
  Transaction --> Refund["Refund of which charge?"]
  Transaction --> Pair["Same money as…"]
  Person --> Link
```

On a transaction, every edit (type, category, note, Paid in cash, On me, Unpair) says **Saved** with **Undo** for 5 seconds. Picking **Refund** as the type asks which charge it refunds, from a plain list of purchases from before it, newest first; the refund then says what it's money back from, and the charge says "Refunded $40.00 · Carbone refund", with each share as "$50.00 − $20.00 refund = owes $30.00".

You can link from a transaction or from a person. Each category has its page in Insights (tap it): its spend, and **Rename**, **Color**, **Merge** and **Archive** right there. All of them at once are on the Categories screen: **Edit categories** on Insights' By category, **Categories** in the laptop's sidebar, and from Accounts, Home's By category and the bottom of the category picker. You can also pick or create a category right on any transaction: the picker shows the likely ones first (the bank's guess, then this merchant's last two), then every category A–Z; typing filters, ↑ ↓ move, and Enter picks the highlighted match. **Create “x”** is its own line, which Enter picks only when nothing matches, so "gift" with Gifts listed picks Gifts ([decision](decisions/2026-12-31_review_cards_faster.md)).

### Insights: where your money goes

**Insights** (the fifth tab) shows a month or a year (Month · Year, ‹ ›): your spend, and how it moved from the period before in words ("$718.81 less than November ($4,565.58). Most of it: Travel, $486.20 less", "most of it" only when it's more than half the change and no more than all of it); while a month or a year is still under way, against the same days of the one before ("So far, $195.77 less than the same days of December (Dec 1–15: $4,300.12)"), so the 1st of a month never reads as a whole month less ([decision](decisions/2027-01-01_insights_so_far.md)); **By category**, this period against the last, each with its two bars and its change ("$112.45 less", "same", "new"; in a year, each one's percent of your spend); twelve months as columns (a year's own, or for a month the twelve up to it) with the average of the months that are over as a dashed line (tap a month in Each month as a list to open it; with a mouse, click its column); and the **top places** with how many payments. Tap a category for its page: its number against last time, its months, its subcategories, its places, **See all N payments**, and Rename, Color, Merge and Archive. On a laptop it opens beside the table.

Every number is your spend, the same as Home's, and each one opens Activity listing exactly the payments that add up to it, under a line naming it ("Coffee in December 2026: $96.88 · your spend", 15 payments). Months before your first payment have no bar and don't count in the average; a month before your start date is as the bank labeled it. No budgets, no goals, no forecasts ([decision](decisions/2026-12-31_insights.md)).

### Smaller flows

- **Categories:** rename, merge and archive them on the Categories screen (merge and archive sit under "Merge or archive"). Merge moves a category's payments, the bank's categories that land in it, and the ones under it, and the button says how many ("Merge 2 payments into Entertainment"). Archive keeps it on its payments but takes it out of the picker, with the ones under it; if the bank's categories land in it, it asks where they go instead (the category it sits under, Food & drink for Bars, else No category, unless you pick), in the same change, so a new payment never lands in an archived category. Payments already here keep theirs ([decision](decisions/2026-12-31_archived_categories_and_the_bank.md)), and one you never labeled stays as the bank labeled it: Tab keeps its category without writing a label on it, so its type is still the bank's and it doesn't count as changed by you ([decision](decisions/2027-01-01_remaps_keep_rows_as_is.md)).
- **Unlink:** right where the link shows, and the balances go back (see "Undo a link").
- **Login expired:** a Reconnect button shows on Accounts (and Home says so), and nothing is lost.
- **Accounts, by bank login:** each login (one sign-in at a bank, such as Chase with its checking and its card) shows once, under the bank's name: its state, why, and its one action (Retry, Reconnect or Disconnect), then each account on it with its payments. Sync now's note is worded from the same state as the rows, so it never says "Up to date" next to a login still pulling its history ([decision](decisions/2026-12-31_accounts_by_login.md)).
- **A sync that fails** says so on its login, why in plain words and when Tab last tried, and Home and Activity say so too, until a sync works. Plaid or the bank having a moment: "Couldn't sync", Retry, and Tab tries again on its own. A login that can't sync again (Tab can't read its saved access, or Plaid no longer has it): "Can't sync any more", with Disconnect. "Up to date" means a sync worked in the last day; otherwise it says when the last one did ([decision](decisions/2026-12-30_login_state.md)).
- **Disconnect always works**, even with Plaid down: Tab stops syncing and gives up its access at Plaid (if Plaid is down, it keeps trying each day until Plaid takes it); its payments stay unless you choose to delete them, and the sheet says which before you confirm.
- **Connecting:** your history takes a few minutes to arrive. Accounts says "Pulling your Chase history…" with the rows so far, then "Up to date"; Home and Activity show a quiet note meanwhile, and every screen fills in as rows arrive, with no reload. A sync that doesn't finish says so, with Retry ([decision](decisions/2026-12-29_live_screens.md)), until one does.
