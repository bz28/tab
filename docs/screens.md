# Screens

Each screen, what it's for, and how you move through it. Screenshots come from the Playwright run (`UPDATE_DESIGN_SHOTS=1 pnpm --filter @tab/web test:e2e`), on the fake December.

## First polish pass

The six screens from the "Tab: UI polish ideas" design, plus the three bugs the audit found ([decision](decisions/2026-12-29_ui_polish.md)). Every amount now shows its cents, terms are dotted words you tap, and forms never grey out Save.

```mermaid
flowchart LR
  H["Home<br/>Owed to you: a row per friend<br/>what for · $80.00 · Remind"] -->|Remind| V["Venmo request, prefilled<br/>(you send it)"]
  H -->|a friend| P["Their card"]
  H -->|"To sort · 4 payments ($126.00) with no category yet → Sort"| N["Activity · To sort"]
  E["Empty Home / Activity"] -->|Connect a bank| PL["Plaid's window, right there"]
  S["Split: tap faces"] -->|Even by default| O["$66.67 · $66.67 · $66.66<br/>Sam's share is a cent less"]
  L["Link Alex's $150.00"] -->|balance hits $0.00| AS["All square with Alex<br/>$80.00 → $0.00 counts down, once"]
```

- **Home:** "Owed to you" lists each friend with what it's for, the exact amount and Remind (when you saved their Venmo username), and the oldest open share. Totals are one sentence of dotted terms. Categories sit in a column with cents. Payments with no category get a nudge that opens exactly them.
- **Activity:** the chips say "Not linked", and "To review" shows no count at zero. The search says "Search payments". With nothing connected it says "Your spending lands here", with Connect a bank right there.
- **Split:** no error before you try. Save is never greyed out. Each line says "your spend" or "owes you". An even split that doesn't divide says who got the cent less.
- **A person:** at $0.00 after a payback, "All square with Alex", what the payment covered, and its history.
- **Sign up:** says what Tab does first, with an example. The button says "Continue with passkey" and fits on a phone.

Tests: J8 (every screen: amounts with cents, no label past its button's edge; `polish.spec.ts`, `fixtures.ts`), J12 (Owed to you rows and Remind, `redesign.spec.ts`, `sheets.test.ts`), H6 (the nudge, `home.spec.ts`, `sheets.test.ts`), B6 and B7 (Split starts right, the odd cent; `split-link.spec.ts`, `odd-cent.test.tsx`), C17 (all square, `split-link.spec.ts`, `sheets.test.ts`), J13 (nothing connected, `home.spec.ts`).

| | Before (phone) | After (phone) | After (laptop) |
| --- | --- | --- | --- |
| Home | ![](design/before-polish/home-december-phone.png) | ![](design/home-december-phone.png) | ![](design/home-december-laptop.png) |
| Home, dark | ![](design/before-polish/home-december-dark-phone.png) | ![](design/home-december-dark-phone.png) | ![](design/home-december-dark-laptop.png) |
| Home, nothing connected | ![](design/before-polish/home-empty-phone.png) | ![](design/home-empty-phone.png) | ![](design/home-empty-laptop.png) |
| Activity, nothing connected | | ![](design/activity-empty-phone.png) | ![](design/activity-empty-laptop.png) |
| To review | ![](design/before-polish/activity-review-phone.png) | ![](design/activity-review-phone.png) | ![](design/activity-review-laptop.png) |
| Split | ![](design/before-polish/split-remove-phone.png) | ![](design/split-remove-phone.png) | ![](design/split-remove-laptop.png) |
| All square | ![](design/before-polish/person-phone.png) | ![](design/person-all-square-phone.png) | ![](design/person-all-square-laptop.png) |
| Sign up | ![](design/before-polish/sign-up-phone.png) | ![](design/sign-up-phone.png) | ![](design/sign-up-laptop.png) |

## The Paper look (redesign)

Every screen in the approved "Paper + Friends" hybrid: warm paper and ink, Instrument Serif for the big numbers, friends as colored faces, money in green and spending in ink, amber only where something waits for you; "Night" in dark mode. Same routes, same actions, same rules; the screenshots in the sections below are all in the new look ([decision](decisions/2026-12-29_paper_redesign.md)).

```mermaid
flowchart LR
  H["Home<br/>hero spend · category key<br/>Owed to you faces"] -->|a face| P["A person's card<br/>owes you $X · why<br/>Request $X on Venmo"]
  H -->|Start| R["To review, card by card<br/>(below)"]
  Row["A row"] -->|Split · Link · a share| Sh["Sheet over the row<br/>bottom on a phone, side panel on a laptop"]
  Sh -->|drag down · Esc · Back| Back["the screen you came from"]
```

- **Sheets over the screen:** Split, Link and a share opened from a screen slide over it (a bottom sheet on a phone, a side panel on a laptop) and close back to it; opened by their address they're pages, as before.
- **To review:** since Dec 30, one card at a time ([To review, card by card](#to-review-card-by-card)); the swipes and ✓ Looks right are gone.
- **Logos:** a row shows the merchant's logo when the bank sent one, else its initial on a tile.

Tests: J9–J11 in `apps/web/e2e/redesign.spec.ts`, and every earlier screen test.

| | Before (phone) | After (phone) | Before (laptop) | After (laptop) |
| --- | --- | --- | --- | --- |
| Home | ![](design/before-paper/home-december-phone.png) | ![](design/home-december-phone.png) | ![](design/before-paper/home-december-laptop.png) | ![](design/home-december-laptop.png) |
| To review | ![](design/before-paper/activity-review-phone.png) | ![](design/activity-review-phone.png) | ![](design/before-paper/activity-review-laptop.png) | ![](design/activity-review-laptop.png) |
| All caught up | | ![](design/review-caught-up-phone.png) | | ![](design/review-caught-up-laptop.png) |
| A row | ![](design/before-paper/row-split-phone.png) | ![](design/row-split-phone.png) | ![](design/before-paper/row-split-laptop.png) | ![](design/row-split-laptop.png) |
| Split, as a sheet | ![](design/before-paper/split-remove-phone.png) | ![](design/sheet-split-phone.png) | ![](design/before-paper/split-remove-laptop.png) | ![](design/sheet-split-laptop.png) |
| Split, as a page | ![](design/before-paper/split-remove-phone.png) | ![](design/split-remove-phone.png) | ![](design/before-paper/split-remove-laptop.png) | ![](design/split-remove-laptop.png) |
| Link | ![](design/before-paper/link-person-phone.png) | ![](design/link-person-phone.png) | ![](design/before-paper/link-person-laptop.png) | ![](design/link-person-laptop.png) |
| A person | ![](design/before-paper/person-phone.png) | ![](design/person-phone.png) | ![](design/before-paper/person-laptop.png) | ![](design/person-laptop.png) |
| People | ![](design/before-paper/people-owed-phone.png) | ![](design/people-owed-phone.png) | ![](design/before-paper/people-owed-laptop.png) | ![](design/people-owed-laptop.png) |
| Categories | ![](design/before-paper/categories-mapping-phone.png) | ![](design/categories-mapping-phone.png) | ![](design/before-paper/categories-mapping-laptop.png) | ![](design/categories-mapping-laptop.png) |
| Home, dark | ![](design/before-paper/home-december-dark-phone.png) | ![](design/home-december-dark-phone.png) | ![](design/before-paper/home-december-dark-laptop.png) | ![](design/home-december-dark-laptop.png) |
| Activity, dark | ![](design/before-paper/activity-dark-phone.png) | ![](design/activity-dark-phone.png) | ![](design/before-paper/activity-dark-laptop.png) | ![](design/activity-dark-laptop.png) |

## Activity, a row, Categories (PR 8)

Activity is every row, newest first (To review was one of its views until Dec 30; it's [cards](#to-review-card-by-card) now). A row's own screen changes its type, category and note and shows its shares, links and history; Categories is where you rename, nest, merge, archive and map the bank's categories. Everything shown is your saved data, and every change goes through the one write path.

```mermaid
flowchart LR
  A["Activity<br/>All · To review · Split · Not linked"] -->|tap a row| R["Row<br/>type · category · note · history"]
  A -->|a match to pick| T["To review: which one is the same money?"]
  R -->|+ New| C["Categories"]
  Acc["Accounts"] --> C
  R & C & A -->|every change| W["one write path → history → Undo"]
```

- **Activity** (`/activity`): search, filters (dates, status, type, amount, account, category, person), the order (newest or biggest first) and four status chips, kept in the address so Back returns to the same list. Laptop keys: J/K move, Enter or O opens, S opens Split.
- **Row** (`/activity/[rowId]`): type, category (with the bank's guess), note, shares, links, the same-money pair, and history with Undo. Split, a share and Link open their sheets (below).
- **Categories** (`/accounts/categories`, also from Home's "Edit categories" and the picker's "Edit categories…", whose back link returns there): categories by name with how many payments each; one sheet per category for name, color and parent, with Merge and Archive under "Merge or archive" (Merge always pressable, naming what it moves; Archive asks where the bank's categories that land there go); "From your bank" maps the bank's words to yours for payments that arrive later.

Tests: G1, G3–G10, G13 (screen parts), the "counts as reviewed" half of G11 (its split half is in `split-link.spec.ts`), J3, J6, J8 in `apps/web/e2e/activity.spec.ts` (each test on a fresh made-up December).

| | Phone | Laptop |
| --- | --- | --- |
| To review | ![](design/activity-review-phone.png) | ![](design/activity-review-laptop.png) |
| Pick the match | ![](design/transfer-tie-phone.png) | ![](design/transfer-tie-laptop.png) |
| Still the same money? (D14) | ![](design/pair-check-review-phone.png) | ![](design/pair-check-row-laptop.png) |
| Still the same money? Its pending side never went through (D15) | ![](design/pair-dropped-review-phone.png) | ![](design/pair-dropped-row-laptop.png) |
| The same, dark (D15) | ![](design/pair-dropped-review-dark-phone.png) | ![](design/pair-dropped-review-dark-laptop.png) |
| A row | ![](design/row-split-phone.png) | ![](design/row-split-laptop.png) |
| A row, after a change | ![](design/row-detail-phone.png) | ![](design/row-detail-laptop.png) |
| Categories | ![](design/categories-mapping-phone.png) | ![](design/categories-mapping-laptop.png) |
| Dark | ![](design/activity-dark-phone.png) | ![](design/row-split-dark-laptop.png) |

## Home (PR 10)

Home is what a period really cost you and what's waiting for you, the screen you see most. Month is the default (this month, New York time); Quarter, Year and Custom sit beside it, with arrows to step back and forward. Every number is the ledger's, and each one opens what's behind it.

```mermaid
flowchart LR
  H["Home<br/>‹ December 2026 ›<br/>Month · Quarter · Year · Custom"]
  H -->|your spend, total paid, paid for others, pending| N["Activity: exactly the rows that number adds up<br/>'Paid for others in December 2026: $230.00'"]
  H -->|See all| A["Activity for the period"]
  H -->|a category, No category, Other| C["Activity: the rows of your spend in it, that period"]
  H -->|To review| R["Activity · To review"]
  H -->|"$X left"| L["Activity · $X left"]
  H -->|Owed to you · today| P["People"]
  H -->|a recent row| Row["The row"]
  H -->|no bank yet: Connect a bank| Acc["Accounts"]
```

- **The numbers:** your spend, large; total paid and paid for others beside it (total paid = your spend + paid for others), each with its ⓘ. Pending charges count and are said so ("Includes $20 pending").
- **Each number opens exactly its rows (P30–P34):** your spend, total paid, paid for others and pending each open Activity listing exactly the period's rows that add to that number (`?counts=…`), under a line with its name, period and meaning and the same amount ("Your spend in December 2026: $545.15 · your share of these payments"). Each row adds to a number by the ledger's one definition (`rowTotals`), which the totals themselves add up.
- **By category:** your spend by category in one bar, subcategories rolled into their parent, the top 5 and Other. Every line opens the rows of your spend in it for the period, Other too (the categories it groups, with a chevron like the rest); the line over the list has the same amount.
- **Owed to you:** everyone whose Venmo username you saved has Remind (a Venmo request filled in for you to send); for the rest, one quiet line under the list, "Add Venmo usernames to send reminders", opens the first of them's page with that field open (P35, P36, P39, N15).
- **Tiles:** To review (its count), Owed to you · today (a balance as of today, the same whatever period you look at; opens People), and **Left to link** when any payment has money not linked yet: the amount, all time, and on how many payments ("$1,250 · on 8 payments"); it opens the "$X left" list, whose badges add up to it.
- **Recent:** the period's newest rows with their badges; See all opens the period in Activity.
- **Before Tab:** a period before you connected says it's as the bank labeled it; one that straddles the day says some of it is as is.
- **No bank connected:** one line and Connect a bank, which opens Accounts.

The period lives in the address (`/?p=quarter&from=2026-10-01`, `/?p=custom&from=2026-11-15&to=2026-12-10`; plain `/` is this month), so Back and a shared link land on the same numbers.

Tests: J7 (People half included: the tile is People's total, and each card adds up from its history), H2, H4, H5, the screen part of H1 and G10 in `apps/web/e2e/home.spec.ts`; P37–P39 in `apps/web/e2e/home-numbers.spec.ts`, P32–P36 in `src/lib/server/labels/home-numbers.test.ts`, P30–P31 in `packages/ledger/test/`; the period's rules in `src/lib/tab/period.test.ts`; the bar's math in `packages/ledger/test/totals.test.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Before (placeholder) | ![](design/before-home-phone.png) | ![](design/before-home-laptop.png) |
| December | ![](design/home-december-phone.png) | ![](design/home-december-laptop.png) |
| Dark | ![](design/home-december-dark-phone.png) | ![](design/home-december-dark-laptop.png) |
| No bank yet | ![](design/home-empty-phone.png) | ![](design/home-empty-laptop.png) |

## Split, Link, a share, People (PR 9)

Split is who's in a row and how it's split; Link is where money that came in goes; a share's own sheet is how one person's part ends (linked, paid in cash, on me, or left open); People is who owes you, as of today. Every amount on them comes from the server: as you edit, the sheet asks the write path what the change would do (`preview`, nothing saved), and Save sends the same change for real, with Undo.

```mermaid
flowchart LR
  R["A row"] -->|Split| S["Split<br/>Even · Custom · Just me · Not mine"]
  S -->|tap a person| Sh["Their share<br/>link a payment · paid in cash · on me · leave open"]
  S -->|"✕ Remove → a payback comes loose"| F["Flag: Relink it"]
  F --> L["Link<br/>a person (oldest first) · pick purchases · not a payback"]
  R -->|money in: Link| L
  P["People<br/>owed to you, today"] --> C["A person's card<br/>paid for · paid back · on me · owes you"]
  C -->|a share| Sh
  C -->|a payback| L
  S & Sh & L -->|preview as you edit, then Save| W["one write path → history → Undo"]
```

- **Split** (`/activity/[rowId]/split`): Even (to the cent), Custom (starts from the amounts on screen; you take the rest, until you type yours), Just me, Not mine. "Who was this for?" is the people picker (the four you split with most, See all N, Find someone…, Add "Name" as a new person; [decision](decisions/2026-12-31_people_picker.md)), ✕ to remove: from the saved split their share spreads evenly over everyone left, you included (the odd cent on you; [decision](decisions/2026-12-31_editing_a_row.md)), and a payback that paid it comes loose, flagged with **Relink it** (where there's something to relink) and **It's handled**.
- **Link** (`/activity/[rowId]/link`, on money in): titled by the payment ("What was Alex's $20.00 for?", where it came from under it); what it's already linked to, each with Unlink; "Something Alex already owes you for" (a ticked share says "Pays it off" or "Pays $x of $y"), "Or something Alex wasn't on yet" (every purchase, with a search), and "Keep it: count the $20.00 as income". The sticky footer: "After Save, Alex owes you", what's still left after the picks with Leave it or Count it as income, and Save, which never waits on a leftover ([decision](decisions/2027-01-01_money_sent_not_counted.md)).
- **A share** (`/activity/[rowId]/share/[personId]`): what they owe, what's settled (each can be taken off), and how it ends: link a payment (money in from any account, theirs first, newest first), paid in cash, on me ("now your spend"), or leave it open.
- **People** (`/people`) and **a person** (`/people/[personId]`): one number per person, owed to you as of today (all time); the card adds it up ("$150.00 − $140.00 = $10.00 owed"), with on me shown apart, and every share and payback with them below, newest first, each one tappable.

A row's screen opens them: **Split** on its shares, each share to its own sheet, and **Link** on money in; People and the loose flags open them too. Opened from a screen, each is a sheet over it; opened by its address, a page.

Tests: J4, J5, the split half of G11 (a row from before Tab split from its own screen) and the screen parts of B1, B2, B4, B5, C6, C9, C10, C12–C16, H3 in `apps/web/e2e/split-link.spec.ts`; what the sheets read and the preview in `apps/web/src/lib/server/labels/sheets.test.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Split: removing Jordan | ![](design/split-remove-phone.png) | ![](design/split-remove-laptop.png) |
| Split: his payback came loose | ![](design/split-loose-phone.png) | ![](design/split-loose-laptop.png) |
| Link to a person | ![](design/link-person-phone.png) | ![](design/link-person-laptop.png) |
| Link: one piece changed by hand | ![](design/link-pick-phone.png) | ![](design/link-pick-laptop.png) |
| People, before | ![](design/before-people-phone.png) | ![](design/before-people-laptop.png) |
| People | ![](design/people-owed-phone.png) | ![](design/people-owed-laptop.png) |
| A person | ![](design/person-phone.png) | ![](design/person-laptop.png) |

## Finishing phase 1 (PR 11)

**Which pending charge became this one? (E4).** When the bank drops two or more pending charges that each had your labels and posts one row without saying which it replaced, Tab won't guess. To review shows a card like the transfer tie: the posted row, the pending charges it could be (each with its split), and **Move its labels** or **Neither**. Your pick moves that charge's labels over through the write path, as you, with Undo; Neither keeps the posted row as it is and marks it reviewed. The row's ✓ waits until you answer; the card is on the row's own screen too. The made-up December has one: two Death & Co tabs ($30, $34) and the $36 row.

```mermaid
flowchart LR
  S["Sync: posted row, no pending id;<br/>two dropped pending rows match"] --> Q["readTab: pendingPicks<br/>(worked out on every read)"]
  Q --> R["To review: the card<br/>(✓ held)"]
  R -->|Move its labels| P["pickPending → carryOver, as you<br/>→ history → Undo"]
  R -->|Neither| V["review: keeps its own labels"]
```

**Phone polish (J8).** Every screen at 390px and at laptop width, light and dark: on a touch screen every control is now at least 44px to tap (`tap` grows a control, `hit` grows only the tap area of a small one, such as an ⓘ or a name in a line; a mouse keeps the 40px layout), long names truncate or wrap instead of spilling into the next card, and nothing ends up under the bottom bar or a sheet's Save bar. `apps/web/e2e/polish.spec.ts` checks all of that on every screen, light and dark, and again with long names.

Tests: E4 in `apps/web/e2e/activity.spec.ts` (and J3, which now answers the card) and `src/lib/server/labels/pending-pick.test.ts`; J8 in `apps/web/e2e/polish.spec.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Pick the pending charge | ![](design/pending-pick-phone.png) | ![](design/pending-pick-laptop.png) |

Before and after the polish pass (top: before; bottom: after):

![Phone, before and after](design/polish-before-after-phone.png)

![Laptop, before and after](design/polish-before-after-laptop.png)

## Connecting a bank, and your start week (first real data)

**History on its way (L1, L2).** Right after you connect, Plaid's history usually isn't ready. Home and Activity show a quiet note ("Pulling your Chase history… 412 payments so far"); Accounts shows each account's state ("Pulling your … history…", then "Up to date · N payments · Synced …"; the rest is in [Accounts tells the truth](#accounts-tells-the-truth-about-sync)). Every screen fills in as rows arrive, with no reload (`components/app-shell/live-data.tsx`).

**Your start week (G14).** To review opens with a one-time note: everything from your start date on (the week before you connected, and since) is here to try Tab; older history is as your bank labeled it. Close it and it stays closed.

```mermaid
flowchart LR
  C["Connect a bank"] --> N["First sync: not ready<br/>Home: Pulling your … history…"]
  N --> W["Plaid's ping: rows arrive"] --> S["The stamp moves:<br/>screens refresh on their own"]
  S --> U["Accounts: Up to date · N payments"]
```

Tests: L1 L2 in `apps/web/e2e/live.spec.ts`; G14 and G10 in `apps/web/e2e/activity.spec.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Home while history comes in | ![](design/home-pulling-phone.png) | ![](design/home-pulling-laptop.png) |
| Accounts, pulling | ![](design/accounts-pulling-phone.png) | ![](design/accounts-pulling-laptop.png) |
| Accounts, up to date | ![](design/accounts-up-to-date-phone.png) | ![](design/accounts-up-to-date-laptop.png) |
| To review's start-week note | ![](design/review-intro-phone.png) | ![](design/review-intro-laptop.png) |

## Accounts tells the truth about sync

Each account shows its bank login's one state, and it stays until a later sync changes it ([decision](decisions/2026-12-30_login_state.md)): **Up to date** (a sync worked in the last day) or **Last synced Dec 28** (longer ago), **Pulling your Chase history…**, **Checking now…**, **Sign in again to keep syncing** with Reconnect, **Couldn't sync** with why, when Tab last tried, and Retry (Tab tries again on its own too), **Can't sync any more** with why and Disconnect, or under **No longer syncing**. Home and Activity carry the same news while something's wrong ("Chase didn't sync. Tab tries again on its own. Accounts ›"). Every account has a plain Disconnect button (no ⋯ menu), and Disconnect always works, even with Plaid down; the sheet says what happens to its payments before you confirm.

```mermaid
flowchart LR
  S["a sync"] -->|works| U["Up to date · N payments"]
  S -->|Plaid, the bank or the network| F["Couldn't sync · why · Retry"]
  S -->|the bank wants your sign-in| R["Sign in again · Reconnect"]
  S -->|Tab can't use the login| X["Can't sync any more · Disconnect"]
  F -->|Retry, a ping or the daily sync works| U
  R -->|Plaid's window, then a sync| U
  X -->|Disconnect| D["No longer syncing · history kept"]
  F & R & X -.-> H["Home and Activity: a note · Accounts ›"]
```

Tests: L7–L12 in `apps/web/src/lib/server/plaid/login-states.test.ts`, `apps/web/src/lib/plaid/login-state.test.ts` and `apps/web/e2e/accounts.spec.ts`.

| | Before (phone) | After (phone) | Before (laptop) | After (laptop) |
| --- | --- | --- | --- | --- |
| Accounts | ![](design/before-accounts-state/accounts-phone.png) | ![](design/accounts-phone.png) | ![](design/before-accounts-state/accounts-laptop.png) | ![](design/accounts-laptop.png) |
| Accounts, dark | ![](design/before-accounts-state/accounts-dark-phone.png) | ![](design/accounts-dark-phone.png) | ![](design/before-accounts-state/accounts-dark-laptop.png) | ![](design/accounts-dark-laptop.png) |
| A sync failed | | ![](design/accounts-failed-phone.png) | | ![](design/accounts-failed-laptop.png) |
| Can't sync any more | | ![](design/accounts-cant-sync-phone.png) | | ![](design/accounts-cant-sync-laptop.png) |
| Home, while something's wrong | | ![](design/home-trouble-phone.png) | | ![](design/home-trouble-laptop.png) |

## To review, card by card

Home's bar ("18 to review · About 2 minutes · 4 look like splits", Start, or R on a laptop) opens `/review`: one card at a time, oldest first. A money-out card asks "Who was this for?" with faces (pre-ticked only after 2+ splits of the same merchant, and it says why); a money-in card asks "Is Alex paying you back?" with his open shares ticked oldest first. The main button names what it saves; a bar names the change with Undo for 5 seconds. On a laptop the queue sits on the left and every button shows its key. Accounts gets Sync now ([decision](decisions/2026-12-30_review_cards.md)).

```mermaid
flowchart LR
  H["Home<br/>N to review · Start / R<br/>(phone: the To review tab, with its count)"] --> Q["One counter: N to do · M not saved yet<br/>Close · Back · Skip"]
  Q -->|tap faces · an amount| A["Custom amounts<br/>Adds up to $X ✓"]
  Q -->|main button| N["Next card<br/>bar: what changed · Undo / ⌘Z"]
  A -->|Save · Next| N
  Q -->|Skip / →| E["back of the line"]
  Q -->|Close / Esc| H
  N -->|none left| C["All caught up<br/>reviewed · splits · paybacks"]
  Acc["Accounts"] -->|Sync now| S["Checking now… per login<br/>once a minute"]
```

Tests: M1–M2 in `packages/ledger/test/suggest.test.ts`; M3–M5 (words) in `apps/web/src/lib/tab/review.test.ts`; M4–M7 and J3 in `apps/web/e2e/review.spec.ts` and `activity.spec.ts`; M8 in `apps/web/src/lib/server/plaid/first-real-data.test.ts` and `apps/web/e2e/sync-now.spec.ts`.

| | Before (phone) | After (phone) | Before (laptop) | After (laptop) |
| --- | --- | --- | --- | --- |
| Home | ![](design/before-cards/home-december-phone.png) | ![](design/review-home-phone.png) | ![](design/before-cards/home-december-laptop.png) | ![](design/review-home-laptop.png) |
| To review | ![](design/before-cards/activity-review-phone.png) | ![](design/review-card-suggested-phone.png) | ![](design/before-cards/activity-review-laptop.png) | ![](design/review-card-suggested-laptop.png) |
| Custom amounts | | ![](design/review-custom-amounts-phone.png) | | ![](design/review-custom-amounts-laptop.png) |
| Next card + Undo | | ![](design/review-next-undo-phone.png) | | ![](design/review-next-undo-laptop.png) |
| Money in | | ![](design/review-money-in-phone.png) | | ![](design/review-money-in-laptop.png) |
| All caught up | ![](design/before-cards/review-caught-up-phone.png) | ![](design/review-caught-up-phone.png) | ![](design/before-cards/review-caught-up-laptop.png) | ![](design/review-caught-up-laptop.png) |
| Accounts: Sync now | ![](design/before-cards/accounts-phone.png) | ![](design/accounts-sync-now-phone.png) | ![](design/before-cards/accounts-laptop.png) | ![](design/accounts-sync-now-laptop.png) |

## People, and what money in paid for

Money in from someone who owes you nothing asks **"What did Sean pay you back for?"**: every purchase, newest first, all history, with a filter; tap one (or several, with amounts that must add up) and Save makes Sean's share of it and links the payment, in one change. Income or a gift, Transfer and Refund are one tap. The Link sheet from Activity, a row, a person or a share is the same flow, with nothing picked for anyone. People has **+ Add person** (with what they already owe), and a person's page has **Paid me back** (Link a transaction · Cash · Other), **Add what they owed before Tab**, **Rename** and **Remove** (only for someone on nothing).

```mermaid
flowchart LR
  M["Money in<br/>Sean Diaz +$47.00"] --> Q{"Sean owes<br/>you something?"}
  Q -- yes --> S["Is Sean paying you back?<br/>his shares, oldest first"]
  Q -- no --> P["What did Sean pay you back for?<br/>pick purchases"]
  S -- "Something else" --> P
  P --> D["One change: Sean added if new,<br/>his share, the link · Undo"]
  M --> O["Income or a gift · Transfer · Refund"]
```

| Phone | Laptop |
| --- | --- |
| ![What did Sean pay you back for, phone](design/money-in-what-for-phone.png) | ![What did Sean pay you back for, laptop](design/money-in-what-for-laptop.png) |
| ![Night, phone](design/money-in-what-for-night-phone.png) | ![Night, laptop](design/money-in-what-for-night-laptop.png) |
| ![People, phone](design/people-list-phone.png) | ![People, laptop](design/people-list-laptop.png) |
| ![Paid me back, phone](design/person-paid-me-back-phone.png) | ![Paid me back, laptop](design/person-paid-me-back-laptop.png) |
| ![A person's history, phone](design/person-history-phone.png) | ![A person's history, laptop](design/person-history-laptop.png) |

## Editing a row (feat/editing)

A row's own screen is where anything about it is fixed, and every edit there says **Saved** with **Undo** ([decision](decisions/2026-12-31_editing_a_row.md)).

- **Type:** Refund is offered on money in; picking it opens **Refund of which charge?** (`/activity/[rowId]/refund`), a plain list of purchases from before it with room for it, newest first. A refund says what it's money back from, with "Change the charge". A refunded charge says "Refunded $40.00 · Carbone refund", and each share "$50.00 − $20.00 refund = owes $30.00".
- **Shares:** each open share has **Paid in cash**, **On me** (save at once) and **Link a payment**; its status reads from how it was settled ("Paid back $20.00 · owes $20.00", "$40.00 on me").
- **Same money:** a paired row shows the other row and **Not the same money: unpair**. Changing its type explains and offers **Unpair and make it Spending**, one change. A transfer that isn't paired has **Same money as…** (`/activity/[rowId]/pair`), rows of the same amount within 10 days.
- **Split:** Custom starts from the amounts on screen; you take whatever is left ("the rest") until you type yours. Removing someone spreads their share evenly, the odd cent on you.
- **A share:** Save is never greyed out ("Pick a payment"), and nothing scrolls under the Save bar.

```mermaid
flowchart LR
  R["A row"] -->|"Type: Refund"| F["Refund of which charge?"]
  R -->|"Same money as…"| P["Rows of the same amount"]
  R -->|"Paid in cash / On me"| S["Saved · Undo"]
  R -->|"paired, new type"| U["Unpair and make it Spending"] --> S
  F --> S
  P --> S
```

| | Phone | Laptop |
| --- | --- | --- |
| A row: settle buttons, Saved · Undo | ![](design/editing/phone-light-01-row-tacos.png) | ![](design/editing/laptop-dark-01-row-tacos.png) |
| A refunded charge | ![](design/editing/phone-light-03-row-carbone-refunded.png) | ![](design/editing/laptop-light-03-row-carbone-refunded.png) |
| A paired row's new type | ![](design/editing/phone-light-07-row-paired-retype.png) | |
| Refund of which charge? (dark) | ![](design/editing/phone-dark-05-refund-sheet.png) | |
| Even → Custom, you take the rest | ![](design/editing/phone-light-09-split-even-to-custom.png) | |
| Paid for others opens its rows | ![](design/editing/phone-light-12-activity-paid-for-others.png) | ![](design/editing/laptop-light-11-home.png) |
| Archive asks where the bank's go | ![](design/editing/categories-archive-phone.png) | |
| Remind or Add Venmo username (as it was then; now one line under the list: see "People tells you what's waiting") | ![](design/editing/home-owed-phone.png) | |
| Jordan's Venmo username | ![](design/editing/venmo-username-phone.png) | |

Tests: P1–P12 in `packages/ledger/test/`, `apps/web/src/lib/server/labels/editing.test.ts` and `apps/web/e2e/editing.spec.ts` (phone and laptop), with B2 and P2/P3 in `split-link.spec.ts`.


## To review as drafts, and one Save

A card's answer is a draft: Next drafts it and shows the next card at once, and nothing counts until **Save** (it was called Confirm before; see [Answers not saved yet](#answers-not-saved-yet-wherever-you-look)). The category is a fixed row on every card. The queue (a column on a laptop, the counter's sheet on a phone) lists what's left: ○ to do, ● drafted (with what it'll do), ⚠ look again. The summary lists every draft by what it does and what it changes; Save saves them all in one tap (tap a line to change it or Discard it first), and what it saved is the confirmation, with Undo ([decision](decisions/2026-12-31_one_save.md)). ([decision](decisions/2026-12-31_review_drafts.md))

```mermaid
flowchart LR
  H["Home: 18 to review<br/>Start · Resume · Save"] --> C["A card<br/>(category row, faces or shares)"]
  C -->|"Next"| C2["The next card still to do"]
  C2 -->|"Back, a card in the queue"| C
  C2 -->|"every card drafted"| S["Ready to save: what changes, each answer"]
  C2 -->|"Save N (header)"| N["N saved: what changed, every answer<br/>Undo · Keep reviewing"]
  S -->|"Save N"| N
  S -->|"tap a line: change or Discard"| C
  N -->|"Keep reviewing · N left"| E["The next card still to do,<br/>or Ready to save when only answers held back are left"]
  N -->|"none left: Back to Home"| H
  N -->|"Undo"| S
```

| | Before | Now |
| --- | --- | --- |
| A card (phone) | ![](design/before-drafts/card-phone.png) | ![](design/drafts/card-phone.png) |
| A card (laptop) | ![](design/before-drafts/card-laptop.png) | ![](design/drafts/card-laptop.png) |
| Money in, drafted (phone) | ![](design/before-drafts/money-in-phone.png) | ![](design/drafts/money-in-drafted-phone.png) |
| The end | ![](design/before-drafts/end-phone.png) | ![](design/drafts/summary-phone.png) |
| A match to pick (Night / Paper) | ![](design/before-drafts/tie-night-phone.png) | ![](design/drafts/tie-phone.png) |
| Activity (phone) | ![](design/before-drafts/activity-phone.png) | ![](design/drafts/activity-phone.png) |
| Activity (laptop) | ![](design/before-drafts/activity-laptop.png) | ![](design/drafts/activity-laptop.png) |

## + Add: money your bank won't show (rows you add)

**+ Add** on Activity (and **Add payment** beside Home's month on a laptop) opens "Add a payment": Money out or Money in, the amount, the day (today unless you change it), what it was, how it was paid (Cash, or Other in your words) and, for money out, a category. It opens on its own screen saying **Added**, with Undo, ready to split. Only rows you added have **Change** and **Delete**; a change opens the payment's next version, saying Saved, with its split carried over; Delete asks once, then says **Deleted** under the payment's name, with Undo ([decision](decisions/2026-12-31_rows_you_add.md)).

```mermaid
flowchart LR
  A["Activity · + Add"] --> S["Add a payment<br/>out/in · amount · day · what · Cash/Other · category"]
  S -->|"Add it"| R["Its screen: Added · Undo<br/>'Added by you · Cash'"]
  R -->|Split| P["Split sheet"] --> R
  R -->|Change| C["Change this payment"] -->|Save| R2["Next version: Saved · Undo"]
  R -->|"Delete → Delete it"| D["Deleted · Undo"]
  D -->|Undo| R
```

| | Phone | Laptop |
| --- | --- | --- |
| Activity, before (no + Add) | ![](design/activity-phone.png) | ![](design/activity-laptop.png) |
| Activity, after | ![](design/added-activity-phone.png) | ![](design/added-activity-laptop.png) |
| Add a payment | ![](design/added-sheet-phone.png) | ![](design/added-sheet-laptop.png) |
| Its screen, split, dark | ![](design/added-row-dark-phone.png) | ![](design/added-row-dark-laptop.png) |
| Deleted, with Undo | ![](design/added-deleted-phone.png) | ![](design/added-deleted-laptop.png) |

Walking through it as a first-time user (phone 390 and laptop 1440, light and dark) found, and this PR fixed: a refusal ("Type how much it was") that stayed beside a field you'd already fixed; a row you added saying "The bank gave no category" and "Your share counts toward your spend" (neither true of it); Undo after Delete only in the history list below (now a button in the Deleted panel); and Home's bare "Add" beside the month switcher reading like adding a month (now "Add payment").

## Activity you can find things in

Activity a month at a time: a sticky header per month with what it cost you (tap it to jump to any month), a header naming what's listed, a date chip with Home's own periods, split rows that say who, every date with its year when it isn't this one, and on a laptop a table with the whole row beside it ([decision](decisions/2026-12-31_activity_you_can_find_things_in.md)).

```mermaid
flowchart LR
  A["Activity<br/>“uber” · Last month · 4 payments · Nov 3 – Nov 28"] -->|date chip| D["Dates<br/>This week · Last week · Last 30 days · This month · Last month · This year · Last year · From/To"]
  A -->|"December 2026 ▾"| M["Jump to a month<br/>by year, with counts"]
  M -->|"Mar 2025"| A
  A -->|"phone: tap a row"| R["Row screen"]
  A -->|"laptop: click a row"| P["The row beside the list<br/>editable, Saved with Undo"]
  P -->|Open, Enter, O| R
```

Tests: T1–T6 in `apps/web/e2e/activity-find.spec.ts`; T1 `src/lib/dates.test.ts` and the stamp in `src/lib/server/plaid/first-real-data.test.ts`; T2 `src/lib/tab/period.test.ts`; T4, T5 `src/lib/tab/views.test.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Before | ![](design/activity-find-before-phone.png) | ![](design/activity-find-before-laptop.png) |
| A 2025 payment, with its year | ![](design/T1-activity-2025-phone.png) | ![](design/T1-activity-2025-laptop.png) |
| Dates | ![](design/T2-dates-sheet-phone.png) | ![](design/T2-dates-sheet-laptop.png) |
| Jump to a month | ![](design/T5-month-picker-phone.png) | ![](design/T5-month-picker-laptop.png) |
| After the jump | ![](design/T5-jumped-to-november-phone.png) | ![](design/T5-jumped-to-november-laptop.png) |
| The table, a row beside it | | ![](design/T6-laptop-table-laptop.png) |
| A payback card, 2025 share | ![](design/T1-payback-card-2025-phone.png) | ![](design/T1-payback-card-2025-laptop.png) |

## Finding anyone to split with (the people picker)

"Who was this for?" is one picker on To review's card and the Split sheet: the four people you split with most (and anyone ticked), **See all N** for everyone, and **Find someone…** under the faces. Type any part of a name, case and accents aside, and tap to tick; when no one has the name, **Add "Name" as a new person** is the last option. On a laptop, / goes to the search and ↵ ticks the top match. The old "+ Add" circle is gone. ([decision](decisions/2026-12-31_people_picker.md))

```mermaid
flowchart LR
  F["Faces: the four you split with most"] -->|"tap"| T["Ticked (a draft)"]
  F -->|"See all 9"| A["Everyone, scrollable"] -->|"tap"| T
  S["Find someone…"] -->|"chloe"| R["Chloé Martin"] -->|"tap or ↵"| T
  S -->|"Dana Fox: no one"| N["Add “Dana Fox” as a new person"] -->|"saved, then ticked"| T
```

| | Before | Now |
| --- | --- | --- |
| The card (phone) | ![](design/before-picker/card-phone.png) | ![](design/picker/card-phone.png) |
| Finding someone (phone) | ![](design/before-picker/add-phone.png) | ![](design/picker/search-phone.png) |
| See all (Night, phone) | | ![](design/picker/see-all-night-phone.png) |
| Someone new (phone) | | ![](design/picker/add-new-phone.png) |
| The card (laptop) | ![](design/before-picker/card-laptop.png) | ![](design/picker/card-night-laptop.png) |
| Finding someone (laptop) | | ![](design/picker/search-laptop.png) |
| The Split sheet | ![](design/before-picker/split-phone.png) | ![](design/picker/split-phone.png) ![](design/picker/split-laptop.png) |

## Answers not saved yet, wherever you look

An answer on a card counts nowhere until **Save**, and every screen says so, with Save beside it: a bar above the tabs on a phone (at the top on a laptop), Home's review bar ("4 not saved yet · 13 to do", Save and Resume), "4 not saved" under To review in the laptop's sidebar, a tag on the payment in Activity, the payment's own screen (Save just this one, or Discard), and a person's page. Numbers stay what's saved. Save is one tap wherever it is; the lines name each payment's amount and day, and "N saved" (what changed, every answer) has Undo until you go on, which puts every answer back, not saved yet. ([decision](decisions/2026-12-31_unsaved_answers.md))

```mermaid
flowchart LR
  C["A card: Next"] --> D["Not saved yet"]
  D --> B["Every screen: N answers not saved yet · Save<br/>Activity tag · row: Save / Discard · person"]
  B -->|"Save, one tap"| N["N saved: what changed, every answer<br/>Undo · Keep reviewing"]
  N -->|"Undo"| D
```

| | Before | Now |
| --- | --- | --- |
| A card after the first answer (phone) | ![](design/before-unsaved/card-phone.png) | ![](design/unsaved/card-phone.png) |
| Home with answers waiting (phone) | ![](design/before-unsaved/home-phone.png) | ![](design/unsaved/home-phone.png) |
| Activity (phone) | ![](design/before-unsaved/activity-phone.png) | ![](design/unsaved/activity-phone.png) |
| The payment's screen (phone) | ![](design/before-unsaved/row-phone.png) | ![](design/unsaved/row-phone.png) |
| The summary | ![](design/before-unsaved/summary-phone.png) | ![](design/unsaved/summary-undone-laptop.png) |
| Home (laptop) | | ![](design/unsaved/home-laptop.png) |
| Activity's tags (laptop) | | ![](design/unsaved/activity-laptop.png) |
| Activity (Night, phone) | | ![](design/unsaved/activity-night-phone.png) |

## Who sent a payment ("Who is this?")

Money in shows its sender as the bank names them. Tab knows them: "Sam P is Sam Park · Change". It doesn't: "From Sam P, as the bank names them. Who is this?", a search of your people, and Add "Sam P" as a new person. Saving the payback remembers the name, so the next payment from it is theirs by itself; a person's page lists the names they go by, with Remove. ([decision](decisions/2026-12-31_sender_names.md))

| | Phone | Laptop |
| --- | --- | --- |
| Who is this? (Link sheet) | ![](design/sender-names/who-is-this-phone.png) | ![](design/sender-names/who-is-this-laptop.png) |
| Searching your people | ![](design/sender-names/search-phone.png) | |
| Picked: Tab remembers it when you save what they paid you back for | ![](design/sender-names/picked-phone.png) | |
| The next payment, matched by itself | ![](design/sender-names/remembered-phone.png) | ![](design/sender-names/remembered-night-laptop.png) |
| Sam's page: names he goes by | ![](design/sender-names/goes-by-phone.png) | |

## Drafted shares in every payback list

Every payback list (the money-in card, the Link sheet, a person's Paid me back) shows the sender's open shares first, then all purchases. A share that's only an answer in To review shows too, marked **Drafted in To review**: on its card, linking to it is an answer too, and Save saves the split first; anywhere else, tapping it says it isn't saved yet, right under it, with **Open in To review**. ([decision](decisions/2026-12-31_drafted_shares.md))

| | Phone | Laptop |
| --- | --- | --- |
| The card: Is this Sam paying you back? | ![](design/payback-drafts/card-shares-phone.png) | |
| The card: Sam's open shares first | ![](design/payback-drafts/card-open-shares-phone.png) | ![](design/payback-drafts/card-open-shares-laptop.png) |
| The Link sheet: a drafted share tapped | ![](design/payback-drafts/link-sheet-phone.png) | ![](design/payback-drafts/link-sheet-night-laptop.png) |
| Sam's Paid me back | ![](design/payback-drafts/paid-me-back-phone.png) | |

## Money in at real size

A money-in card ticks nothing for you: the sender's open shares, newest first, and **Link · Next** until you tick one. The heading names who and how ("Alex Chen paid you · Zelle"). Money from no one asks "What's this $500.00?", with **Income or a gift · Next** as the main button and Who is this? for someone paying you back; no purchase list until you say who. The main button stays at the bottom of the screen ([decision](decisions/2026-12-31_money_in_real_size.md), cases X1–X4).

```mermaid
flowchart LR
  A["Money in"] --> B{"Who sent it?"}
  B -- "no one yet" --> C["What's this $500.00?<br/>Income or a gift · Next"]
  C -- "Who is this? → someone" --> B
  B -- "someone who owes you" --> D["Is this (them) paying you back?<br/>newest first, none ticked"]
  B -- "someone who owes nothing" --> F
  D -- "tick a share" --> E["Yes, link $40.00 · Next"]
  D -- "Something else" --> F["What did (they) pay you back for?<br/>25 at a time"]
```

| | Before (phone) | Phone | Laptop | Phone, Night | Laptop, Night |
| --- | --- | --- | --- | --- | --- |
| Mobile deposit | ![](design/before-money-in/X1-deposit-phone.png) | ![](design/X1-deposit-phone.png) | ![](design/X1-deposit-laptop.png) | ![](design/X1-deposit-dark-phone.png) | ![](design/X1-deposit-dark-laptop.png) |
| Zelle from Alex | ![](design/before-money-in/X2-zelle-phone.png) | ![](design/X2-zelle-phone.png) | ![](design/X2-zelle-laptop.png) | ![](design/X2-zelle-dark-phone.png) | ![](design/X2-zelle-dark-laptop.png) |
| Mobile deposit | ![](design/before-money-in/V1-deposit-phone.png) | ![](design/V1-deposit-phone.png) | ![](design/V1-deposit-laptop.png) | ![](design/V1-deposit-dark-phone.png) | ![](design/V1-deposit-dark-laptop.png) |
| Zelle from Alex | ![](design/before-money-in/V2-zelle-phone.png) | ![](design/V2-zelle-phone.png) | ![](design/V2-zelle-laptop.png) | ![](design/V2-zelle-dark-phone.png) | ![](design/V2-zelle-dark-laptop.png) |

## Review cards, faster

The category search picks what you see: likely ones first, Enter on the highlighted line (the exact name you typed, else the first match), and **Create “x”** as its own line. A money-out card with no category says **pick one**, and the summary lists those first under **Still no category**. A "which one is the same money" card comes before the payments it's about (VENMO PAYMENT, Dec 21, before the two $32 Venmos). Pre-ticks say "N of M times" ([decision](decisions/2026-12-31_review_cards_faster.md), cases W1–W6).

| | Before (phone) | Phone | Laptop | Phone, Night |
| --- | --- | --- | --- | --- |
| "gift" in the category search | ![](design/before-review-cards-W1-picker-phone.png) | ![](design/W1-category-search-phone.png) | ![](design/W1-category-search-laptop.png) | ![](design/W1-category-search-dark-phone.png) |
| The summary, Still no category | | ![](design/W3-still-no-category-phone.png) | ![](design/W3-still-no-category-laptop.png) | ![](design/W3-still-no-category-dark-phone.png) |
| The queue, a tie first | | | ![](design/W5-tie-first-laptop.png) | |

## Undoing a link

Unlink sits on every link where it's listed, no sheet: a payment's **Linked to** (the purchase, whose share, how much), each share of a purchase ("Paid back by Sam Park · Venmo · Tue, Dec 22"), each payment on a person's page, and the Link and share sheets. A link whose payback put Sam on the purchase asks "Was Sam in it?" first ([decision](decisions/2026-12-31_undoing_a_link.md)). A type that takes shares or paybacks away says what, before saving.

```mermaid
flowchart LR
  U["Unlink"] -->|"a plain link"| S["Saved · Undo"]
  U -->|"this payback put Sam on it"| Q["Was Sam in it?"]
  Q -->|"Sam wasn't in this"| S
  Q -->|"Just unlink"| S
  T["A new type"] -->|"takes shares or links away"| L["What goes, and what comes loose"] --> S
```

| | Phone | Laptop |
| --- | --- | --- |
| A payment's Linked to | ![](design/unlink/phone-03-payment-linked-to.png) | |
| Was Sam in it? | ![](design/unlink/phone-04-payment-question.png) | ![](design/unlink/laptop-04-payment-question.png) |
| The same, Night | ![](design/unlink/phone-04-payment-question-night.png) | |
| On a purchase's share | ![](design/unlink/phone-07-purchase-question.png) | ![](design/unlink/laptop-07-purchase-question.png) |
| On a person's page | ![](design/unlink/phone-10-person-question.png) | ![](design/unlink/laptop-10-person-question-night.png) |
| A new type says what comes off | ![](design/unlink/phone-11-retype-links-off.png) | ![](design/unlink/laptop-11-retype-links-off.png) |
| The share sheet; beside Activity | | ![](design/unlink/laptop-13-share-sheet-question.png) ![](design/unlink/laptop-14-activity-beside.png) |

Tests: O5–O11 in `apps/web/e2e/unlink.spec.ts` (phone and laptop); O1–O4, O12 in `packages/ledger/test/unlink.test.ts`; O1–O3, O10–O12 in `apps/web/src/lib/server/labels/unlink.test.ts`.

## Periods around today

On Home, Week, Month, Quarter and Year land around today: from this month, **Week** is this week (Sunday to Saturday), never the month's first week, and Month from a quarter, a year or this week is this month. On Activity, new dates show **Finding…** over a loading list until their payments are here, never the last list's payments or totals under the new heading; if the list can't be read, it says so with **Try again** ([decision](decisions/2026-12-31_periods_around_today.md), case T7). Made-up rows: Joe Coffee today, Old Bookshop last week.

```mermaid
flowchart LR
  H["Home · December 2026"] -->|Week| W["This week: Dec 27 – Jan 2"]
  W -->|Month| H
  W -->|See all| A["Activity · This week"]
  L["Activity · Last week"] -->|This week| F["This week · Finding…"] --> A
```

| | Before (phone) | Phone | Laptop | Phone, Night | Laptop, Night |
| --- | --- | --- | --- | --- | --- |
| Home, Week from December | ![](design/before-periods-home-week-phone.png) | ![](design/t7-home-this-week-phone.png) | ![](design/t7-home-this-week-laptop.png) | ![](design/t7-home-this-week-dark-phone.png) | ![](design/t7-home-this-week-dark-laptop.png) |
| Activity, This week | | ![](design/t7-activity-this-week-phone.png) | ![](design/t7-activity-this-week-laptop.png) | ![](design/t7-activity-this-week-dark-phone.png) | ![](design/t7-activity-this-week-dark-laptop.png) |
| Activity, finding new dates | | ![](design/t7-activity-finding-phone.png) | ![](design/t7-activity-finding-laptop.png) | ![](design/t7-activity-finding-dark-phone.png) | ![](design/t7-activity-finding-dark-laptop.png) |
| Activity, the new list couldn't be read | | ![](design/t7-activity-failed-phone.png) | ![](design/t7-activity-failed-laptop.png) | | |

## Insights

A fifth tab: a month or a year against the one before, by category, month by month and by place, with one category opened (its own screen on a phone, beside the table on a laptop). Every number is your spend and opens Activity listing exactly its payments. Each category's page has Rename, Color, Merge and Archive, and By category has Edit categories ([decision](decisions/2026-12-31_insights.md), cases Y1–Y12).

```mermaid
flowchart LR
  I["Insights<br/>December 2026"] -->|"a category"| C["Food & drink<br/>its months, subcategories, places"]
  I -->|"any number, a place"| A["Activity: exactly those payments<br/>'Coffee in December 2026: $96.88'"]
  C -->|"See all 32 payments · $612.40"| A
  C -->|"a subcategory"| S["Coffee's page"]
  C -->|"Rename · Color · Merge · Archive"| E["the Categories sheet"]
  I -->|"Edit categories"| K["Categories"]
```

| | Phone | Laptop |
| --- | --- | --- |
| December | ![](design/insights-month-phone.png) | ![](design/insights-month-laptop.png) |
| Food & drink opened | ![](design/insights-category-phone.png) | ![](design/insights-category-laptop.png) |
| See all: exactly its payments | ![](design/insights-category-payments-phone.png) | ![](design/insights-category-payments-laptop.png) |
| Rename, 2 taps from Insights | ![](design/insights-rename-phone.png) | ![](design/insights-rename-laptop.png) |

## People tells you what's waiting

A person's page starts with their money in that isn't linked yet ("Waiting to link", newest first, each with Link), and the sum line under the big number is gone. Paid me back is **Link a transaction** or **Another way** (How: Cash, Zelle, Other), starting at what they owe. One word list: "What Alex owed before Tab", "Linked $26.00 from Jordan", and the hidden side of a pair says where it counts ("counted in Venmo"). Home's Owed to you has one quiet line for Venmo usernames to add (cases N12–N15). Made-up December.

| | Before (phone) | Phone | Laptop | Phone, Night | Laptop, Night |
| --- | --- | --- | --- | --- | --- |
| Waiting to link | ![](design/before-people-waiting-person-phone.png) | ![](design/person-waiting-phone.png) | ![](design/person-waiting-laptop.png) | ![](design/people-waiting-person-sam-dark-phone.png) | ![](design/people-waiting-person-sam-dark-laptop.png) |
| Paid me back, Another way | ![](design/before-people-waiting-paid-me-back-phone.png) | ![](design/person-another-way-phone.png) | ![](design/person-another-way-laptop.png) | ![](design/people-waiting-paid-me-back-dark-phone.png) | ![](design/people-waiting-paid-me-back-dark-laptop.png) |
| Home's Owed to you, one Venmo line | ![](design/before-people-waiting-home-owed-phone.png) | ![](design/home-add-venmo-phone.png) | ![](design/home-add-venmo-laptop.png) | ![](design/people-waiting-home-owed-dark-phone.png) | ![](design/people-waiting-home-owed-dark-laptop.png) |
| The hidden side of a pair | | ![](design/people-waiting-hidden-pair-phone.png) | ![](design/people-waiting-hidden-pair-laptop.png) | ![](design/people-waiting-hidden-pair-dark-phone.png) | ![](design/people-waiting-hidden-pair-dark-laptop.png) |

## I covered it, from a person's page

Beside **Paid me back**, **I covered it** opens "You're covering Sam": an amount that starts at what they owe on purchases, the same list as Another way ("Covers their oldest shares first, or tick which"), and one line that says what happens before you save: "$50.00 moves into your spend · Sam owes you $50.00 after". It saves as On me on each share it reaches, with one Undo. What they owed before Tab stays, and the sheet says so (case N18, [decision](decisions/2027-01-01_i_covered_it.md)). Made-up December.

```mermaid
flowchart LR
  P["Sam's page"] -->|I covered it| S["You're covering Sam: amount, shares, what moves"]
  S -->|Save| D["On me on each share, oldest first · You covered $50.00 for Sam · Undo"]
  S -->|tick a share| S
```

| | Before (phone) | Phone | Laptop | Phone, Night | Laptop, Night |
| --- | --- | --- | --- | --- | --- |
| The two buttons | ![](design/before-person-cover-phone.png) | ![](design/person-cover-button-phone.png) | ![](design/person-cover-button-laptop.png) | | |
| You're covering Sam | | ![](design/person-cover-sheet-phone.png) | ![](design/person-cover-sheet-laptop.png) | ![](design/person-cover-sheet-dark-phone.png) | ![](design/person-cover-sheet-dark-laptop.png) |
| A part, $50.00 | | ![](design/person-cover-part-phone.png) | ![](design/person-cover-saved-laptop.png) | | |
| What Alex owed before Tab stays | | ![](design/person-cover-before-tab-phone.png) | | | |
