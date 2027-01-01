# Tab: ease-of-use audit (audit_ux3)

2026-12-31. Tab `main` at `19b0ff8` (#36), run on this computer: production build (`next build` and `next start`), Postgres 16 in Docker, and the repo's own fake Plaid server. Everything used made-up data.

**Test account.** One new user, signed up through the real passkey flow. A script I wrote (`apps/web/scripts/ux3-two-years.ts`, not committed) loaded this history:
- 2,491 payments from Jan 2025 to Dec 2026, about 104 a month.
- 6 accounts on 4 logins: Chase Total Checking and Chase Sapphire, Amex Gold, BofA Savings and the BofA Customized Cash card, and Venmo.
- Regular money: paychecks, rent, subscriptions, and card payments that pair with their other side.
- Friend money: Venmo to and from 6 friends (some under other names, such as "Sam P" and "Riley K."), Zelle in and out, and Venmo cash-outs with fees.
- One stranger (Sean Diaz), three pending charges, and one starting balance.

Tab's start date is Oct 1. Oct–Nov were labeled the way a person would: about 50 splits, about 60 paybacks linked, and 90% marked reviewed. That left **118 cards in To review**.

**How I tested.** Every task was done in this computer's Chrome at **390 px (phone)** and **1440 px (laptop)**, in light and dark. Insights isn't on main, so I skipped it. The unlink fix on `feat/unlink` isn't pushed, so unlink was tested as it is on main.

## The short version

- **Activity is solid.** Month jump, search totals and the "before Tab" divider all work well. It loses points on width and truncation.
- **The review cards are fast to answer.** 1 tap for "just me", 3 for an even split.
- **But review has three big problems:**
  - It never says clearly whether anything counts yet.
  - The money-in cards give no help finding the right purchase.
  - Saving is a separate two-step batch, while every other screen saves the moment you tap.
- **One real bug (500):** Undo on an older split whose share was already paid back fails with "That couldn't be saved. Try again", and trying again can never work.
- **The worst silent change:** changing a split, paid-back row's type to Transfer drops its links with no warning and no trace on the person's page.

## Timings and taps

| Task | Phone | Laptop | Notes |
|---|---|---|---|
| Find a payment from 21 months ago | 2 taps, ~2.6 s | same | Month jump sheet with counts: good |
| Review a card: just me | 1 tap | Enter | — |
| Review a card: even split with 2 friends | 3 taps | 2 keys + Enter | Friends past the first 4 need See all (+2 taps) |
| Custom split amounts | +1 tap, type 2 boxes | same | No auto-balance: you fix your own share by hand |
| Save the answers | 2 taps plus a summary screen | same | "Save N" → Ready to save → "Save N" |
| Money in from a known friend | 2 taps if their share is listed | same | If not, a list of every purchase, newest first |
| Money in from a stranger | 3 taps + find a purchase | same | The default button files it as Income |
| Paid me back: link | 2 taps | same | You search all money in yourself |
| Paid me back: cash | 4 taps + typing | same | Amount not prefilled |
| Add a person | 3 taps + typing | same | Clear |
| Add a cash payment | 3 taps + typing | same | It doesn't count in your spend, which surprises people |
| Rename a category | 4 taps, 2 screens deep under Accounts | same | No toast after saving |
| Disconnect | 2 taps | same | Clear dialog |

---

## Findings, ranked by how much they get in the way

### P0: wrong or lost work, or a dead end

1. **Undoing an older split after it was paid back fails with a 500.**
   - **What I saw:** Via Carota was split with Priya. Priya's Venmo was linked to it and cash was recorded against it. Tapping Undo on the "Split: just you → you $35.79, Priya $35.79" history entry showed red "That couldn't be saved. Try again".
   - **Server log:** `delete from "shares"` failed on foreign key `links_user_id_share_id_shares_user_id_id_fk`. The same 500 happened earlier on Kung Fu Tea, which had three shares, one of them linked.
   - **Where it breaks:** `apps/web/src/lib/server/labels/persist.ts:86` deletes shares that links still point at. A fresh Just me on the same row works, because its plan loosens the link first ("Priya's $40.00 payback is no longer linked… Relink it / It's handled"). The undo path skips that step.
   - **Fix:** make undo go through the same planning step that loosens the links of dropped shares and records them as loose, so it shows the same warning and "Relink it". If that's not wanted, refuse the undo up front with a plain reason ("Priya's $40 payback is linked to this split. Unlink it first"). Pin it with a test that undoes an older split under a link.

2. **Changing a split, paid-back row to Transfer drops its links silently.**
   - **What I saw:** one tap on Transfer, then a toast "Saved · Undo". The Shares and Links sections disappear.
   - **The side effects:** Priya's $83.40 Venmo now shows "$55.11 left", and her page says "settled". Neither her page nor the payment says why.
   - **Also confusing:** the payment's History lists "Type: Spending → Transfer" with an Undo, but never names the row that changed.
   - **Fix:** before a type change that drops shares or links, show the same inline warning Just me shows ("Priya's $15.11 payback and $20.68 cash will come loose"). Name the other row in the history of every row it affects ("Via Carota: Spending → Transfer").

3. **The money-in cards don't help you find what was paid back.**
   - **What Tab lists:** "What did Morgan pay you back for?" and Sean Diaz's card both list every purchase newest first. Payments from Oct 6 and Dec 28 start with Dec 31 pending charges, things bought after the payment, plus "your $56.30 Venmo to Morgan Diaz".
   - **The same problem on the person page:** Paid me back → Link a transaction lists every incoming payment, payroll and interest included. Priya's own payments aren't first.
   - **Fix:**
     - (a) List the sender's open shares first.
     - (b) Then purchases in the 60 days before the payment, nearest date first, with amounts close to the payment ranked up.
     - (c) Hide purchases after the payment date behind "Later purchases".
     - (d) In Paid me back, show that person's own payments first, matched by name and remembered names.

4. **Tapping "Save · Next" with nothing picked looks like nothing happened.**
   - **What I saw:** on Morgan's card the only response is "Tap what Morgan paid you back for", shown under a 25-item list, below the fold on a phone. There's also no answer for "I don't know yet" or "for something before Tab".
   - **Fix:**
     - Disable the main button until something is picked, with the reason on the button itself ("Pick what it paid for").
     - Add "Leave it unlinked · Next", which keeps the "$X left".
     - Add "What they owed before Tab", which adds a starting balance for that person from the card.

5. **Does anything count before I save?** The app gives three different answers.
   - The review note: "Nothing counts until you save."
   - The row screen: "It counts as yours, in the bank's category, until you say who it was for."
   - Home: your spend already includes all 118 unreviewed rows.
   - **Fix:** pick one true sentence and use it everywhere: "Until you review it, a payment counts as yours in the bank's category. Your answers change the numbers when you save." Cut "Nothing counts until you save" from the intro and from Ready to save.

### P1: slows or confuses someone on every visit

6. **There are two save models.**
   - Review answers wait in a batch: "1 not saved yet" and "Save 1", then a Ready to save screen, then Save again.
   - Everything else saves instantly: the row screen, the Split sheet's × ("Removed Sam Park · Undo", while a "Save split · No changes" button sits right below), Paid me back, categories and people.
   - A first-time user can't tell which is which. The "1 answer not saved yet" bar then follows them onto every page.
   - **Fix:** keep the batch, since Ready to save is a good summary, but make it a single tap. Each card's main button records the answer. The top "Save N" goes straight to saving and shows the summary as the confirmation with Undo, not as a second gate.
   - On the Split sheet, choose one model: either live edits, with the "Save split" button removed, or a draft everywhere.
   - Label each screen's save state the same way: "Saved" toast or "Not saved yet".

7. **The phone has no To review tab.** The bottom bar is Home · Activity · People · Accounts, with no count. The laptop sidebar shows "To review 118".
   - **Fix:** add To review with its count as a bottom tab. It's the second priority of this audit, and the way back into a half-done batch.

8. **The review card cuts off the date.**
   - "BofA Customized Cash Rewards ·772…" on phone pushes the date off entirely. "Wed, Oc…" on Sam's card.
   - The date matters more than the full account name for "who was this for?".
   - **Fix:** put the date first ("Thu, Oct 15 · Amex ··1007") and shorten account names to the bank plus the last 4 digits.

9. **A stranger's payment defaults to Income.**
   - Sean Diaz's card has "Income or a gift · Next" as the main button, so Enter files a probable payback as income.
   - The Activity list shows the same row as "Payback · $47.00 left", so the list and the card disagree.
   - The helper text talks about the interface ("Income or a gift is the button below…").
   - **Fix:** the main button for money from a named person is "Who is this?" or Link. Income is a secondary button. Make the list's type label match whatever the card would save.

10. **Custom split amounts don't balance.**
    - Setting Priya to $40 gives "$100.08 · $9.96 over" and then a refusal. You recompute your own share by hand.
    - **Fix:** your share is "the rest" and updates as you type (the Split sheet already calls it "the rest"; the card doesn't). Add "$9.96 left to place" with a button to put it on you.

11. **Removing someone from a custom split spreads their share evenly.**
    - Removing Sam's $30.04 raised Priya's custom $40 to $55.02 ("owes $15.02 more").
    - **Fix:** in Custom mode, a removed share goes to you. Show it before saving ("Sam's $30.04 moves to you").

12. **Skipped cards come back to the top**, so the one card you can't answer (Morgan's) is first every time.
    - **Fix:** remember skips for the session and put skipped cards last, marked "Skipped".

13. **The person page hides the answer to "did they pay me?"**
    - Priya's unlinked Venmo (+$83.40, in To review) isn't on her page.
    - Her $104.08 appears three times: the big number, the equation, and the four tiles.
    - **Fix:** add "Waiting to link: $83.40 from Priya, Dec 28 · Link" at the top of her page. Keep the big number and the tiles, and drop the equation line.

14. **Activity at 1440 px wastes a third of the screen yet truncates.**
    - The table is capped at about 720 px next to a 350 px side panel, leaving about 400 px empty.
    - Account ("Chase Sapph…") and Category ("Income · In…") truncate.
    - On a phone, the category shrinks to "Ba…", "Restaur…", "Shop…" because the full account name comes first.
    - **Fix:**
      - Let the table grow to the space available.
      - Shorten account names to the bank plus the last 4 digits.
      - On a phone, show the category first and the account second.
      - Drop the "Income · Income" double label.

15. **Payments from friends don't map to the friend, or to a category.**
    - The Venmo to "Sam P" shows "○ No category" everywhere, and the friend isn't shown next to it.
    - Plaid's TRANSFER_IN and TRANSFER_OUT have no row in "From your bank", so they can't be mapped.
    - **Fix:**
      - Show the remembered person next to a Venmo or Zelle name ("Sam P → Sam Park").
      - On the card, ask "Paying Sam back, or something you bought?", which saves Spending with a category.

### P2: friction and missing shortcuts

16. **Filters are missing common cuts:** amount (over $X, or an exact amount), status (To review, Split, Not linked), sort by amount, "Last 30 days" and "Last year".
    - The quick chips are "All · Transfers · Not linked". "To review" or "Split" would earn that space more than Transfers.
    - On a phone the chip row shows a scrollbar, a white track in dark mode, and cuts "Not linked" at the edge.
    - Numbers have no thousands separators: "2491 payments", "Show 2491 payments".

17. **The face order changes between cards** (Priya, Morgan, Sam, Riley, then Priya, Sam, Morgan, Riley), so the number keys pick different people on each card.
    - **Fix:** keep the order stable within a session and show why ("most split with").
    - Also: after you click a card in the laptop list, Enter re-clicks the list item instead of "Split · Next". Move focus into the card after picking one.

18. **"More options for this payment" leaves review without a way back.**
    - It opens the row screen, whose back link says "‹ Activity" and goes to /activity, even though the URL has `back=/review`.
    - **Fix:** honor `back` and label it "‹ To review".

19. **Accounts aren't grouped by bank login.** Disconnect and Reconnect appear on every account, so a single Amex or BofA problem shows Reconnect or Retry twice.
    - After Sync now, "Up to date: nothing new yet." appeared next to every account still saying "Pulling your … history…", which contradicts it.
    - No bank names or balances are shown.
    - **Fix:** group by login under the bank's name, with one status and one action per login, and word the Sync now result to match the rows.

20. **Categories are buried under Accounts.** There's no search on a 27-category, 35-bank-row page (about 3,800 px), and a rename saves with no toast.
    - Bank rows read like machine output: "Bank's Food and drink beer wine and liquor".
    - **Fix:**
      - Put Categories in the sidebar, or in Activity's category filter.
      - Add a find box.
      - Fold "From your bank" under each category ("3 of your bank's categories land here").
      - Show a "Renamed · Undo" toast.
      - Link each category to its payments.

21. **Adding a cash payment surprises people.** "Not in your spend: it counted when the money left your bank (an ATM withdrawal, say)" contradicts "Dinner at Lupa, $60, Cash".
    - You can't split it on the Add form, so you add first and split after.
    - **Fix:** add "Who was this for?" faces to the Add form, and say it in one line: "Cash came out of your bank earlier (an ATM), so this doesn't add to your spend again. Split it to track who owes you."

22. **Paid me back cash:** the amount is empty, though prefilling what they owe ($20.68) saves typing. "Cash" and "Other" are nearly the same form.
    - **Fix:** prefill the amount, and make one "Another way" tab with a How choice (Cash, Zelle, Other).

23. **Vocabulary drifts across screens:** "Starting balance" (Home's Owed to you) vs "what they owed before Tab" (People). The toast "Linked Priya Shah to Priya" reads oddly. The phrase "counted once" on the hidden side of a transfer pair doesn't say which side counts.
    - **Fix:** one word list, used everywhere: "before Tab"; "Linked $83.40 from Priya"; "Same money as Venmo −$56.30 · counted there".

24. **Home's "Owed to you" card gives everyone a large "Add Venmo username" button.** It crowds out the amounts and cuts names ("Casey Nguy…").
    - **Fix:** one quiet "Add Venmo usernames to send reminders" line under the list.

### P3: polish

25. **Logo tile overlap:** on the row screen and the person page, the 56 px logo tile or avatar overlaps the big amount or the line under it, at phone and laptop sizes.
26. **Misaligned labels:** "Amount" and "Date" sit on different baselines in Add a payment and in Cash.
27. **Duplicate counters in review:** "Card 1 of 118", "118 to do" and a progress bar. Keep one.
28. **Laptop review list has no dates**, and names are cut ("Zelle payment fro…"). Add the date, and tidy all-caps bank names ("MORGAN DIAZ paid you · Ze…").
29. **The sign-in headline is stuck on December** ("Know what December really cost you"). It should name the current month, or no month. `docs/demo.md` says "Create account with Face ID / Touch ID", but the button reads "Continue with passkey".
30. **Keyboard hint mismatch:** "1–9 tick shares" shows on a card with no shares.
31. **Leaving the site with unsaved answers shows Chrome's generic "Leave site?"** Because drafts are kept on the server (the banner survives navigation), either drop the prompt or say "Your 1 answer is kept. Finish later from To review."
32. **No confirmation on rename:** a category rename gives no visible confirmation.

---

## PR-sized batches (each a page or less)

**Batch 1: undo and type changes never lose links or fail** (findings 1, 2)
- The undo plan loosens or refuses dropped shares that links point at (a test undoes an older split under a link and under a cash payment).
- A type change that drops shares shows the Just me warning first.
- Every row a change touches names the other row in its history.
- Root: one planning step for "shares are going away", used by split, just me, setType and undo.

**Batch 2: money in finds the right purchase** (findings 3, 4, 9, 15)
- Rank: the sender's open shares, then purchases in the 60 days before the payment (close amounts first), with later ones folded away.
- Paid me back shows that person's own payments first.
- The main button is disabled with its reason until something is picked, plus "Leave it unlinked · Next" and "What they owed before Tab".
- A stranger's money defaults to Who is this?, and the list's label matches the card.
- Remembered names show next to Venmo and Zelle rows.

**Batch 3: one save model and one sentence about counting** (findings 5, 6, 31)
- Each card's answer is recorded. One tap on "Save N" saves, and the summary with Undo is the confirmation.
- The Split sheet picks live or draft.
- One sentence about what counts before review, used on the intro, the row screen, Home and Ready to save.
- The "Leave site?" prompt goes, since drafts are already kept.

**Batch 4: review card layout on a phone** (findings 7, 8, 12, 17, 18, 27, 28, 30)
- To review tab with its count in the phone bar.
- Date first with short account names.
- Skipped cards go last.
- Stable face order and focus.
- Back from More options returns to To review.
- One counter, dates in the laptop list, and hints that match the card.

**Batch 5: splits that add up by themselves** (findings 10, 11, 21)
- Your share is the rest, with live "$X left to place".
- A removed share in Custom mode goes to you, shown before saving.
- Add a payment gets Who was this for? and the clearer one-line note.

**Batch 6: Activity at real size** (findings 14, 16)
- The table fills its width, with short account names and category-first on a phone.
- Filters for amount, status and sort, and date presets.
- Chips for To review and Split.
- Thousands separators and the scrollbar fixed.

**Batch 7: People tells you what's waiting** (findings 13, 22, 23, 24)
- "Waiting to link" on the person page, and the equation dropped.
- Cash prefilled, with one "Another way" tab.
- One word list for before Tab, links and pairs.
- Home's Venmo nudge becomes one line.

**Batch 8: Accounts and Categories** (findings 19, 20, 32)
- Accounts grouped by bank login, with one status, one action and matching Sync now wording.
- Categories in the nav, with find, bank words folded under each category, rename toast and Undo, and a link to each category's payments.

**Batch 9: polish** (findings 25, 26, 29)
- Tile and avatar overlap, label baselines, the December headline, and the demo doc's button name.

## What works well and should stay

- Activity's month jump sheet, with every month and its count.
- Search shows your spend and total paid for the result, with Clear filters.
- The "Before Oct 1…" divider in the list.
- The review card's faces with live even amounts, and the laptop keyboard hints.
- Ready to save's "What changes" summary (spend by month, owed to you by person).
- Just me's warning and "Relink it / It's handled" when a link comes loose.
- The disconnect dialog, which says the other account on the same login goes too, with keep or delete history.
- Error wording on Accounts and Home ("American Express wants you to sign in again… Nothing is lost meanwhile").
- Add person in one dialog, with "They already owe you".
- Dark mode: no contrast problems beyond the scrollbar track.

## Not checked

- Insights: not on main.
- `feat/unlink`: not pushed.
- The real Plaid Link window: it's external, and the fake server doesn't draw it.
- iOS Safari specifically: phone width was tested in desktop Chrome.
- Accuracy of the numbers (another agent owns that). One oddity for them: after the Transfer change in finding 2, Priya's page reads "settled" while $55.11 of her payment sits unlinked.
