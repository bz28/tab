# Tab accuracy audit: the money (report only, no PRs)

Tab `main` at `19b0ff8`, run locally on this computer: Node 24, pnpm 10, Postgres 16 in Docker. Every number here is invented.

**Bottom line.** The money math in `packages/ledger` holds up. Shares, splits, rounding, refunds, links, periods and time zones came through fuzzing and checks across screens without a wrong number. The wrong numbers come from three gaps at the edges:

1. Money you move between two of your own bank accounts is never paired.
2. A pair or a link survives the bank removing one of its rows.
3. One screen, Home's Owed to you card, uses two definitions of the same number.

I confirmed 9 bugs, each reproduced by a test that fails today. They are ranked below by how wrong a number the user sees.

## How it was checked

- **Two years at real size, through the real sync and write path.** This is `apps/web/src/audit/seed/twoyears.test.ts`.
  - 2,836 rows from Jan 2025 to Dec 2026, over 3 banks and 6 accounts: Chase Checking, Sapphire and Savings; Citi Checking and Double Cash; and Venmo.
  - They came in through `syncItem` with the fake Plaid bank, and include paychecks, rent, card payments, savings moves, Chase→Citi moves, Venmo and Zelle in and out, merchant refunds, odd cents, rows pending at the end, and 228 rows before the start date.
  - They were then labeled through the real write path: 541 labeled rows and 388 settlements. That covers even, three-way, custom and "not mine" splits, refunds of charges, Venmo and Zelle linked to people, cash, on me, 30 cash rows you added (15 of them split), paid another way, a starting balance, and 30 drafts saved (half confirmed).
  - At that size, all 96 checks across Home and Activity agree: 24 months × 4 numbers, plus each year's month headers. `check()` is clean, owed to you equals the sum of open shares, and `readTab` takes 106 ms.
- **The app in a browser, on that data.** `next dev` ran on port 3300 with the database `tab_audit`, and I signed up with a virtual passkey (`apps/web/e2e-audit/browse.mjs`).
  - December: Home shows Your spend $9,787.93 and Activity's header shows $9,787.93. Owed to you is $8,640.42, which equals People's six balances added up.
  - On Home for 2026, finding 1's effect shows in Your spend and Not linked yet (numbers below).
- **Random sequences through the real write path and sync, against Postgres.** This is `apps/web/src/audit/fuzz/writepath.fuzz.test.ts` (fast-check).
  - About 75 runs of 30 to 70 steps, about 3,000 steps in all. Each step is one of: split, custom split, add or remove a person, link, link to a person, unlink, cash, on me, unsettle, paid back for, paid another way (and removing it), refund of a charge, set type (with or without unpair), the rest is income, not a payback, pair, unpair, pick a tie, add, edit or delete a cash row, a starting balance, a draft saved and confirmed (and Save's Undo), undo of the last or any past entry, or a pairing run. The bank side adds new rows (some pending), pending rows posting (some with a tip), a new version of a row with a new amount or name, rows removed, card payments, savings moves, Zelle in and merchant refunds.
  - After every step it checks:
    - `check()` is clean, and no settlement sits on a share that no longer exists;
    - no payment has less than $0 left;
    - the hidden half of a pair adds nothing;
    - total paid = your spend + paid for others;
    - Home equals Activity's header and the sum of its month headers, for each of the four numbers in every month and year;
    - the category bar adds up to your spend;
    - owed to you = the People cards = the open shares;
    - a refused change writes nothing;
    - a user change never edits a bank row (rule 1);
    - undo puts the state back exactly;
    - running pairing twice makes nothing new.
- **Three focused passes, run in parallel:** screens (`src/audit/screens/`), pairing and the types table (`src/audit/pairing/`), and periods (`src/audit/periods/`). I re-ran each of their repro tests myself and they fail as described.
- **Running the tests.** From `apps/web`, run `DATABASE_URL=postgres://tab:tab@localhost:5432/tab_test npx vitest run src/audit/<folder>`. These tests live on the branch `audit/accuracy-tests` only, which is never merged.

## Confirmed bugs, worst number first

### 1. Money moved between two of your own bank accounts counts as spend, and the other side asks to be linked as a payback. The full amount, every time. (High)

- **What the user sees.** You move $1,000.00 from Chase Checking to Citi Checking, with both connected:
  - Your spend and Total paid go up by $1,000.00.
  - The $1,000.00 arriving at Citi is a Payback waiting in To review ("Is Alex paying you back?") and adds $1,000.00 to Not linked yet.
  - In the two-year data, 14 such moves put **$8,030.99 into 2026's Your spend**, 6.7% of the $119,422.42 Home shows. They are also **$14,717.14 of the $14,869.59** in Home's Not linked yet.
- **Repro.** `src/audit/repro/own-transfer.test.ts`, "R2", through the real sync with two fake banks:
  - Chase "Online transfer to Citi": Plaid amount 1000, TRANSFER_OUT / TRANSFER_OUT_ACCOUNT_TRANSFER, Dec 10.
  - Citi "Online transfer from Chase": −1000, TRANSFER_IN / TRANSFER_IN_ACCOUNT_TRANSFER, Dec 10.
  - Then `runPairing`. Result: `expected 100000 to be +0` (December's Your spend), and no pair was made.
- **Root cause.**
  - `packages/ledger/src/pairing.ts` has only two rules: `venmo` and `card`.
  - `asIsType` (`ledger.ts`) leaves TRANSFER_*_ACCOUNT_TRANSFER as Spending and Payback on purpose, because Zelle and Venmo with friends look the same.
  - `docs/decisions/2026-12-29_default_types.md` says that for these, "pairing (both sides in Tab) or you decide". But no pairing rule covers a bank-to-bank move.
  - Savings moves escape only because `OWN_MONEY_MOVES` makes both sides Transfers. They aren't paired either: 24 of 24 unpaired in the seed.
- **Fix.** A third exact rule in `findTransfers`, `own`, with the same tie handling:
  - money out of one of your non-Venmo accounts and money in to another of yours;
  - the same amount, the right way round, within `PAIR_WINDOW_DAYS`;
  - both filed by the bank as a transfer: TRANSFER_OUT_* on the out side and TRANSFER_IN_* on the in side;
  - neither side's name says a person or app (reuse `personApp`: Zelle, Venmo, Cash App, PayPal);
  - exactly one match each, or it's a tie for the user.
  - The savings pairs then come out of the same rule.
  - Update the decision note, and pin it with R2, a tie case (two $1,000 arrivals) and a Zelle case (never pairs).

### 2. When the bank removes one side of a pair, the pair stays: the money counts twice or not at all. The full amount. (High)

- **What the user sees.** Take a Venmo-funded Chase debit of $82.00 paired with the Venmo payment to Alex.
  - If the bank removes the Chase row and sends it again under a new id (Plaid does this), **Total paid and Your spend read $164.00**.
  - If the bank removes the Venmo row, the Chase row stays hidden behind it, so **$0.00 counts** although $82.00 left Chase.
  - Re-pairing, and the tie a second $82 would raise, are both blocked.
- **Repro.** `src/audit/pairing/sync-pairs.test.ts`:
  - "the Chase side removed and re-sent under a new id": `expected 16400 to be 8200`.
  - "the Venmo side removed by the bank": `expected +0 to be 8200`.
  - My fuzz reached the same state in 3 of 30 runs, in card-payment pairs. There both sides are Transfers, so no number moved.
- **Root cause.**
  - The sync marks a removed row with a direct `update … set removed = true` (`lib/server/plaid/sync.ts:191-197`) and never takes its pair apart.
  - `runPairingIn` (`write-path.ts:226-250`) takes apart only stale card pairs.
  - `possibleMatches` treats every id in `state.pairs` as taken, dead rows included.
  - `invalid()` sees `pair-row-gone`, but refuses only *new* problems, so it stays.
- **Fix.** In `runPairingIn`, next to the stale-card pass, unpair through the write path (as sync, with history) every pair whose hidden or counted row is removed or no longer current, before `findTransfers`. Keep-apart names only the dead row, so the survivor pairs with the re-sent row in the same run or raises the tie. Pin it with both tests.

### 3. When the bank drops a row a payback is linked through, the person's balance goes wrong, and can flip to "You owe Sam". The linked amount. (High)

- **Setup.** A pending $60.00 charge is split with Sam, and Sam's $30.00 Zelle is linked to his share. Then the bank drops the charge, and it never posts:
  - Sam's card reads **"You owe Sam $30.00"**.
  - Home's Owed to you and People's total each fall by $30.00.
  - Not linked yet shows $0.00 where it should show $30.00.
- **The other way.** If the bank drops the Zelle instead (a reversed payment), Sam reads settled up although no money came.
- **Repro.** `src/audit/screens/removed.test.ts`: `expected -3000 to be +0` and `expected +0 to be 3000`. `check()` reports `share-over` and `link-from-gone-payment`, which the write path then ignores as old problems.
- **Root cause.**
  - `owedOn` already counts a removed row as owing $0.
  - But settlements on it, and links from a removed payment, still count in `personCard`, `settledOn`, `linkedFrom` and `leftOnPayment` (`packages/ledger/src/totals.ts` and `ledger.ts`).
  - The E6 flag meant for this, `flaggedLinks` (`lib/server/plaid/questions.ts:40`), is worked out but no screen reads it.
- **Fix.**
  - One ledger definition: a settlement counts only while its share's row is live, and for a link, its payment too. Apply it in `indexLedger`, `scanLedger`, `settledOn`, `settledBy`, `personCard` and `trimPayment`.
  - Show `flaggedLinks` as a came-loose flag ("the bank dropped Made-up Bistro: relink Sam's $30.00").
  - Keep `carryOver` moving those settlements when the dropped pending row did post under a new id.
  - Pin it with both cases.

### 4. While the bank side of a Venmo payment is pending, the payment counts twice. The full amount, for 1 to 3 days. (Medium; needs Ben's decision)

- **What the user sees.** The Venmo row posts at once and the Chase debit is pending for a day or two. Meanwhile Your spend, Total paid and pending include it twice, and the pending Chase row sits in To review. The same happens to a card payment whose checking side is pending and lacks the card-payment words.
- **Repro.** `sync-pairs.test.ts`, "the Chase side pending, then posted": `expected 16400 to be 8200` while pending, then correct once posted.
- **Root cause.** `possibleMatches` skips pending rows. That is written down as intended in `docs/decisions/2026-12-29_transfer_pairing.md`, but it breaks rule 5 while the row is pending.
- **Fix** (changes a written decision, so it's Ben's call):
  - Let a pending row be a candidate when the match is exact: the Venmo row names the account, or there is exactly one match.
  - `carryOver` already moves the pair to the posted row.
  - With fix 2, a pending row dropped without posting unpairs itself.

### 5. Home's Owed to you doesn't add up to the people listed under it. Every negative balance. (Medium)

- **What the user sees.** Alex owes $80.00. A $20.00 store refund with no charge picked is split with Sam, so Sam's balance is −$10.00.
  - Home shows **Owed to you $70.00** over a list showing only "Alex $80.00".
  - People shows Sam at −$10.00.
- **Repro.** `src/audit/screens/probe1.test.ts`, H1: `expected 7000 to be 8000`.
- **Root cause.** `lib/server/screens/home.ts:43` lists only `owes > 0`, while the headline is `owedToYou().total`, which nets negatives. Two definitions share one card.
- **Fix.** Keep the ledger's net total, which People also shows. List every non-zero balance under it, with a negative one worded "You owe Sam $10.00" as People does. Pin it with "the list adds up to the headline".

### 6. Undoing a split, or a new person with a starting balance, after it was paid back crashes the save instead of saying why. No wrong number; the user gets an error. (Medium)

- **Steps.**
  1. Split Whole Foods ($86.40) with Jordan.
  2. Link Jordan's $43.20 Zelle to it.
  3. In History, Undo the split.
- **What happens.** The write path plans it, passes every check, then Postgres refuses: `violates foreign key constraint "links_user_id_share_id_shares_user_id_id_fk"`. The server action throws, the transaction rolls back, and no message tells you to unlink first.
- **Same crash in other cases:**
  - an on-me mark on the share (`on_me_marks_…_fk`);
  - undoing "New person" after a payment was linked to that person's starting balance (`starting_balances` FK).
- **Repro.** `src/audit/repro/undo-split.test.ts`, tests R1, R1b (paidInCash, onMe) and R1c: each throws the FK error where a refusal was expected. The fuzz hit it too: 5 throws in about 75 runs.
- **Root cause.**
  - `undoEntry` (`lib/labels/apply.ts:387`) refuses only when the entry's own slots changed since.
  - A link, cash or on-me mark added later on one of those shares is a different slot.
  - `check()` (`packages/ledger/src/check.ts`) never reports a settlement whose share no longer exists, because its `share-over` loop walks only `allRefs`. So `refusal()` has nothing to refuse, and the database's foreign key is the only guard.
- **Fix.** The ledger should know this rule, not only the database:
  - `check()` reports `settlement-on-gone-share`: a settlement whose share isn't in `allRefs`, or whose starting balance is gone.
  - `problemWords` says "Jordan's $43.20 on Whole Foods is paid back: unlink it first". Undo then refuses with those words.
  - The same rule guards every other planner that removes a share.
  - Pin it with R1, R1b and R1c.

### 7. Activity's person filter misses a payment linked only to that person's starting balance. No total changes; a payment is missing from the list. (Low)

- **Repro.** `src/audit/screens/probe2.test.ts`, H3. Alex's $40 Venmo is linked to his starting balance. Activity filtered to Alex lists nothing, while Alex's page lists the Venmo.
- **Root cause.** `peopleOn` (`lib/tab/views.ts:207`) reads only settlements whose share has a `rowId`.
- **Fix.** Use `refPerson(ledger, s.share)` for links from this payment.

### 8. A backwards date range on Activity lists nothing, where Home flips it. (Low)

- **Repro.** `/activity?from=2026-12-20&to=2026-12-05` shows "0 payments · $0.00". `/?p=custom&from=2026-12-20&to=2026-12-05` shows Dec 5 – Dec 20 with its real totals. The test is `src/audit/periods/pure.test.ts`, "REPRO: … backwards date range".
- **Root cause.** `filtersFrom` (`lib/tab/views.ts:165-166`) keeps the order, while `periodFrom` (`lib/tab/period.ts:73`) swaps it. The Dates sheet allows either order.
- **Fix.** One shared date-range reader for both screens, earlier day first.

### 9. Activity accepts a day that doesn't exist, "Feb 31". No wrong total. (Very low)

- **Repro.** `filtersFrom(new URLSearchParams("from=2026-02-31")).from` returns `"2026-02-31"`.
- **Root cause.** `views.ts:152` checks only the shape. Home uses `isLocalDate`.
- **Fix.** Use `isLocalDate` here too.

## Checked and sound

- **One definition per number.**
  - Home's four numbers, Activity's filtered header and month headers, the category bar, the No-category nudge, Not linked yet and the `view=left` list, People, each person's page, and To review's "what changes" are all worked out from the ledger's `rowTotals`, `totals`, `personCard` and `owedToYou`.
  - The browser does no money math beyond the ledger's own functions, run on the server's slice. The screens pass found no second computation, except Home's owed list (bug 5).
  - Each row screen's slice gives the same owed, open, refunded and "$X left" as the whole state.
  - Categories shows counts, no money.
  - Insights isn't on main, so it wasn't checked.
- **The five rules after every kind of change.** No fuzz run broke them, apart from bugs 2, 3 and 6. Refused changes wrote nothing, user changes never touched a bank row, undo of the change just made always restored the state exactly, and pairing was idempotent.
- **Periods.**
  - The ledger's New York time zone matches the system's own time-zone data from 2020 to 2030, at every minute around each daylight-saving switch.
  - Every day falls in exactly one week (Sunday to Saturday), month, quarter and year. Moving back or forward never leaves a gap or overlap.
  - Activity's presets are exactly Home's periods.
  - An 11:30pm Dec 31 charge posting Jan 2 counts in December.
  - A week across New Year splits into month headers that add up.
- **"This week" showing older payments** (fix in flight on `fix/periods`, not duplicated). The server's This week list holds exactly that week's rows. What I saw points to the browser: `ActivityScreen` keeps the previous list drawn while the new one loads (`components/activity/activity-screen.tsx:116-118`). Not confirmed in a browser.
- **Pairing and the types table.**
  - 20,000 random rows agree with the money-in table in `docs/decisions/2026-12-30_before_your_start_date.md`, across account kinds, Zelle and Venmo names, and both sides of the start date.
  - 20,000 random row sets: pairs are one to one and the same amount, ties are never guessed, and a pair never adds more than its amount.
  - A new version of either side moves the pair and counts once.
  - Linking from, or retyping, a paired row in a way that would break the pair is refused.
- **Rounding.**
  - Even splits give leftover cents to the first people listed.
  - Refunds shrink shares in proportion by largest remainder, add up exactly, and never take a share below $0.
  - Removing someone from a custom split puts the odd cent on you.
  - A tip on a custom split is spread in proportion and flagged to confirm.
  - Plaid's dollars become cents from the decimal text, never by float math.
  - All of this ran with odd amounts (33.33, 12.34, 7.01…), with `check()` clean.

## Open, not confirmed as bugs

- **Merging a category writes labels onto rows you never touched** (`planMerge`, `lib/labels/changes.ts:1026-1030`). Those rows stop being "as is", so their as-is type is frozen from then on. No wrong number was found from it.
- **Unpairing a Venmo cash-out** makes the Venmo side count as spend and the bank deposit "$X left". This is by design (D7), but worth a look from whoever owns ease of use.
