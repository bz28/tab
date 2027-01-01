# Decisions

One short note per decision. Newest decisions go at the bottom of this list.

| Note | Decision |
| --- | --- |
| [Name](2026-12-28_name.md) | The app is called Tab |
| [Sources](2026-12-28_sources.md) | Bank accounts and Venmo, both through Plaid; Venmo statement upload later |
| [Remove someone from a split](2026-12-28_remove_someone_from_a_split.md) | Superseded: their share spreads evenly over everyone left, the odd cent on you ([Editing a row](2026-12-31_editing_a_row.md)) |
| [Pending charges](2026-12-28_pending_charges.md) | Count toward your spend, marked "pending" |
| [History before Tab](2026-12-28_history_before_tab.md) | Older rows kept as is, still editable (start date now a week before you connect: [Your start date](2026-12-29_start_date.md)) |
| [Expected rows](2026-12-28_expected_rows.md) | Later phase |
| [You owing someone](2026-12-28_you_owing_someone.md) | Later phase; for now label your Venmo to them as spending |
| [Linking](2026-12-28_linking.md) | Any money in, any account; to a person or exact purchases; every amount editable; plus Paid in cash and On me |
| [$X left on a payment](2026-12-28_x_left_on_a_payment.md) | Stays on the row as "$X left"; never counted on its own; link it or set it to income |
| [Repo](2026-12-28_repo.md) | Public, `bz28/tab` |
| [Merging](2026-12-28_merging.md) | The orchestrator merges once the review loop is clean and full CI is green |
| [Linear](2026-12-28_linear.md) | Not used; decisions live here and in PR descriptions |
| [Built for](2026-12-28_built_for.md) | Ben first, set up so others can be added without a rebuild |
| [Screen tests](2026-12-28_screen_tests.md) | Playwright checks layout at phone and laptop size, not pixels; light and dark follow the device |
| [To review keys and transfer ties](2026-12-29_review_keys_and_transfer_ties.md) | J/K move, Enter clears a row in To review; a tie is a pick card, and ✓ waits for the pick (To review itself is now cards: [To review, card by card](2026-12-30_review_cards.md)) |
| [Refunds](2026-12-28_refunds.md) | A refund of a charge shrinks its shares in proportion and follows its split |
| [On me, and starting balances](2026-12-28_on_me_and_starting_balances.md) | On me only on a purchase's share; starting balances count on the person, in no month |
| [Money math details](2026-12-28_money_math_details.md) | Leftover cents, adding to a custom split, unlinking, untouched money in, positive totals, purchase dates |
| [Sign-in and the walls between users](2026-12-28_sign_in_and_walls.md) | Passkeys via Better Auth, sign-up by invite code; Postgres row-level security; tokens encrypted |
| [Modified rows](2026-12-28_modified_rows.md) | A Plaid modification is a new version of the row; the old one is marked superseded, never edited |
| [The one write path](2026-12-29_one_write_path.md) | Changes saved as exact patches with history; undo writes them back; what no longer fits comes loose and is flagged |
| [How the bank sync decides](2026-12-29_plaid_sync.md) | Pending pairs with posted only when the match is unique both ways; start date is your first connection; disconnect revokes at Plaid first, then keeps or deletes |
| [Transfer pairing](2026-12-29_transfer_pairing.md) | Exact rules; a bank row saying Venmo is the evidence when Venmo names no account, a named account must match; ties go to you; unpairing sticks |
| [Split and Link screens](2026-12-29_split_and_link_screens.md) | Live numbers from the server's preview; Remove spreads from the saved split; a person's pieces become editable picks |
| [The Paper redesign](2026-12-29_paper_redesign.md) | Paper + Friends look; Split, Link and a share as sheets over the screen; swipe to review with a 5-second Undo; logos read from the raw row; Request on Venmo |
| [How Tab deploys](2026-12-29_deploy.md) | Production builds migrate through Neon's direct URL, previews never; one owner login, user work as tab_app; Vercel Cron GETs the daily sync; OAuth banks return to Accounts, which reopens Plaid's window |
| [Your start date](2026-12-29_start_date.md) | Tab starts 7 days before your first connection; that week goes through To review; worked out on every read; no To review questions about older rows |
| [Starting categories](2026-12-29_default_categories.md) | Every user gets Tab's nested set, mapped from Plaid's finer categories where they split better; once, as the sync, never over yours |
| [Money that isn't spending](2026-12-29_default_types.md) | Untouched card payments and savings or investment moves are Transfers; Zelles and other transfers stay as they are; car loans are spend |
| [Screens stay current](2026-12-29_live_screens.md) | A stamp polled every 3 s while history comes in (10 s otherwise) refreshes the screens; each login shows how far its history has got |
| [Card-payment pairing](2026-12-29_card_payment_pairing.md) | Only a checking row that pays a card can pair with a card's payment; never a Zelle or Venmo; named last four must match |
| [UI quality kit](2026-12-29_ui_quality_kit.md) | `DESIGN.md` is the brief for every UI change; Vercel's, Emil Kowalski's and shadcn's skills vendored with their licenses; the review loop checks UI diffs against a UI checklist |
| [UI polish](2026-12-29_ui_polish.md) | One money format with cents; dotted terms; Save never greyed out; Owed to you rows with Remind; "Not linked"; the No category nudge; settling up shows |
| [Why the daily sync timed out](2026-12-30_sync_speed.md) | The ledger's checks read one index (linear, not quadratic); the sync's changes and rows go in batches; each login is its own unit in the daily sync |
| [To review, card by card, and Sync now](2026-12-30_review_cards.md) | One card at a time from Home's bar; who to suggest is a rule (2+ splits of the merchant; a sender by exact name), never saved until you press; the next card waits for the save; Sync now without the billed refresh, once a minute per login |
| [One table for untouched money in](2026-12-30_before_your_start_date.md) | Money out unchanged; money in by one table on any date (card payments, loan credits, cash advances Transfers; winnings and paychecks Income; merchant credits Refunds); money that could be a person asks from the start date on and is quiet before it |
| [People you add, and what money in paid for](2026-12-30_people_and_money_in.md) | One reader for a row's name (Venmo notes, Zelle); money in from someone who owes nothing asks "What did Sean pay you back for?" over every purchase, one change; + Add person, rename, remove; Paid me back another way as tagged cash settlements |
| [A login's state](2026-12-30_login_state.md) | One state per bank login, from the code its last sync stopped on, read everywhere; errors sorted once (temporary, needs you, permanent); a failure stays until a sync works; Disconnect always works |
| [Editing a row](2026-12-31_editing_a_row.md) | Removing someone spreads evenly (odd cent on you); you take the rest of a custom split; Refund picked with its charge; pairing has a screen and a type change unpairs in one step; statuses from how a share was settled; every edit says Saved with Undo |
| [Archived categories and the bank](2026-12-31_archived_categories_and_the_bank.md) | The bank map never points at an archived category: archiving moves its bank categories in the same change; old maps fixed by the sync |
| [Home's numbers open their rows](2026-12-31_home_numbers_open_their_rows.md) | One per-row definition of what each total counts, so each of Home's numbers opens exactly its rows; Remind for everyone owed, and one line for the usernames to add |
| [Rows you add](2026-12-31_rows_you_add.md) | + Add for cash and other money your bank won't show: rows of their own provider ("manual"), versioned on every change, deleted and undone through the write path; option A: never in your spend, their shares count in owed to you |
| [One people picker](2026-12-31_people_picker.md) | "Who was this for?" is one picker on the card and the Split sheet: the four you split with most, See all N, and a Find someone… search (any part of a name, case and accents aside) with Add "Name" as a new person last |
| [Who sent a payment](2026-12-31_sender_names.md) | Money in asks "Who is this?" (search your people, or add the name as someone new); saving the payback remembers the name they go by (`person_names`, one person per name, through the write path), so the next payment from it is theirs by itself |
| [Drafted shares in payback lists](2026-12-31_drafted_shares.md) | The sender's open shares first in every payback list, drafted ones marked; in To review linking to one is a draft (Save saves the split first), elsewhere it says so and offers Open in To review; Link on money in opens its To review card when that card is its payback card (a tie or a pending pick opens the Link sheet) |
| [Each screen gets only what it shows](2026-12-31_screens_read_what_they_show.md) | The server works out each screen's view and sends only its rows and numbers; a change reads the screen on screen again, never your whole history |
| [Money in at real size](2026-12-31_money_in_real_size.md) | A payback ticks nothing for you (its open shares newest first); money from no one asks "What's this $500.00?" with Income or a gift first and no purchase list until you say who; "Alex Chen paid you · Zelle"; the main button stays in view |
| [Money in finds the right purchase](2026-12-31_money_in_finds_the_purchase.md) | Purchases up to the payment's day, newest first, later ones folded; What they owed before Tab and Leave it unlinked end the card; the reason sits at the main button; with no one said the card follows the row's type (Who is this? for a payback); a person's own payments first; "Sam P → Sam Park" |
| [One Save, one sentence about what counts](2026-12-31_one_save.md) | Save is one tap everywhere and what it saved is the confirmation, with Undo; one sentence about what counts; the Split sheet says Not saved yet; the browser asks before leaving only while a write is unanswered |
| [To review's card layout](2026-12-31_review_card_layout.md) | A To review tab with its count on the phone; the day first and short account names; skipped cards last for the sitting; one face order, most split with first; More options back to To review; one counter; keys that match the card |
| [Review cards, faster](2026-12-31_review_cards_faster.md) | A pre-tick needs more than half of your answered rows at that place ("3 of 4 times"); the category search picks the highlighted match on Enter and creates only when nothing matches, likely ones first; "No category · pick one" and "Still no category"; a tie before the payments it's about |
| [Property tests are awaited](2026-12-31_property_tests_awaited.md) | Every `fc.assert` is awaited; type-aware lint refuses any floating promise, in source and tests |
| [Undoing a link](2026-12-31_undoing_a_link.md) | Unlink where each link shows; a share records the payback that made it, so unlinking that asks "was Sam in it?" and can take the share off in the same change |
| [Periods around today](2026-12-31_periods_around_today.md) | Switching Week, Month, Quarter or Year lands around the day in view closest to today: Week from this month is this week |
| [Accounts by bank login](2026-12-31_accounts_by_login.md) | Accounts shows each bank login once, under its bank's name, with one state and one action over its accounts; Sync now's words come from that same state |
| [Screen tests run on one fixed today](2027-01-01_screen_tests_fixed_today.md) | Every screen test runs on Thu, Dec 31, 2026, 9pm New York: the server's calendar reads it only when `TAB_E2E=1` (never on Vercel), and the browser's clock is set to the same instant |
| [A remap keeps the past where it was, and the row stays as is](2027-01-01_remaps_keep_rows_as_is.md) | A remap, archive or merge keeps old payments in their category with no labels (`landed`), so their type stays the bank's; `changedByYou` is the one "did you change this?"; labels older remaps wrote come off by history (`backToAsIs`) |
| [Dropped rows and paybacks](2026-12-31_dropped_rows_and_paybacks.md) | A settlement counts only while every row it goes through is live; the bank dropping one flags it to relink; Undo lets go of (and flags) a payback its share no longer holds, and check() refuses leaving one on nothing; Home lists every balance under Owed to you |
| [A pair whose amounts came to differ](2026-12-31_pair_amounts_differ.md) | Keep the pair and ask: Keep paired (at those amounts; asks again if either changes) or Not the same money |
| [A pair whose pending side never went through](2027-01-01_dropped_pending_pairs.md) | A pair you made on a pending row the bank dropped waits 7 days from the drop, then asks: Keep paired (the side still here counts) or Not the same money |

## Adding a decision

New decisions go here, as a note, and in the description of the PR that makes them. Not in Linear.

Name the file `YYYY-MM-DD_<snake_case_topic>.md` and add a line to the table above. Keep it short (under about 40 lines) and use fake data only.

```markdown
# Title (YYYY-MM-DD)

**Decided by:** <who>, YYYY-MM-DD

## Decision

What was decided, in one or two sentences.

## Why

The reason. If none was given, say so and state the evident reason briefly.

## Worked example

Concrete fake numbers (Alex, Sam, Jordan), or for a process decision, a short concrete scenario.
```
