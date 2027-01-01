# @tab/ledger

Tab's money math: splits, links, refunds, tips, totals and who owes you, as plain functions on whole cents. It never reads the clock, files, the network or randomness, so every screen and total agrees to the cent and every rule can be tested.

```mermaid
flowchart LR
  L["Ledger<br/>bank rows + your labels + settlements"] --> F["a function<br/>(split, link, refund…)"]
  F -->|ok| N["new ledger<br/>+ anything that came loose"]
  F -->|can't save| E["the reason<br/>($10 gap, $10 over)"]
  N --> T["totals, person cards, owed to you"]
```

- `effectiveLabels`, `asIsType`, `MONEY_IN`, `mayBeAPerson`, `canPayBack`: what an untouched row is. Money out as always; money in by one table on any date; money in that could be a person asks from your start date on and is quiet before it; your labels always win ([decision](../../docs/decisions/2026-12-30_before_your_start_date.md)).
- `splitEven`, `splitCustom`, `justMe`, `notMine`, `addPerson`, `removePerson`: who each row is for.
- `linkToShares`, `linkToPerson`, `paidInCash`, `onMe`, `unlink`: how shares get paid back. `madeShare`, `takeBack`: a share a payback made records it (`Share.madeBy`); "they weren't in this" unlinks and takes that share off, back to your part (O1–O4, [decision](../../docs/decisions/2026-12-31_undoing_a_link.md)).
- `paidBackFor`: money in for purchases you pick: what the sender owes on each is paid first, the rest becomes their share out of yours, and the payment is linked to it (rule 4 holds, N2, N3, N11). `paidAnotherWay`: a payment off your accounts as cash settlements tagged with its id, oldest first or the shares you pick (N7) ([decision](../../docs/decisions/2026-12-30_people_and_money_in.md)). `onMeFor`: I covered it, an On me on each of a person's purchase shares it reaches (N18, [decision](../../docs/decisions/2027-01-01_i_covered_it.md)). Both spread an amount by one rule, `spreadOver`: over the shares in order (oldest first, or as picked), each up to what it has open.
- `leftOnPayment`, `withMoneyLeft`, `setRestIsIncome`, `notPayback`: the "$X left" on money in.
- `applyRefund`, `carryOver`: refunds, and a pending row posting (tips).
- `totals`, `personCard`, `owedToYou`, `purchaseDate`: the numbers, by purchase day in your time zone (`totals` can be limited to a list's rows, so a filtered list adds up the same way).
- `rowTotals`, `addsTo`, `countedIn`: what one row adds to each total, the one definition `totals` adds up and Activity lists a number's rows by (`addsTo` ≠ 0), so a number on Home and the rows it opens are the same sum.
- `yourSpendBy` (with `byCategory`, `byCategoryGroup`, `byPlace`, `byMonth`, `within`), `compareSpend`, `leadingChange`, `changeOf`, `averageCents`, `percentTenths`: Insights. Your spend over a range split by a key per row, each row's `rowTotals` into one part, so the parts add up to `totals`' your spend exactly; two ranges side by side; the biggest move; an average to the cent and a percent in tenths, integers only ([decision](../../docs/decisions/2026-12-31_insights.md)).
- `spendGroups`, `spendGroupOf`: Home's category bar: subcategories rolled into their parent, the top few, and Other (`rest`: the groups it holds).
- `countsInSpend`, `ADDED_ROW_TYPES`: rows you add yourself (cash, money your bank won't show). Option A: one rule, `countsInSpend`, keeps them out of your spend, total paid and paid for others (that money counted when it left your bank); their other people's shares still count in what's owed to you. Only Spending, Income or a Payback, never refunded, never paired ([decision](../../docs/decisions/2026-12-31_rows_you_add.md)).
- `check`: every rule at once; empty means sound. It reads one `indexLedger` (rows by id, each charge's refunds, what's settled on each share and linked from each payment, built in one pass), so it grows with the ledger, not its square: it runs twice on every change.
- `findTransfers`, `possibleMatches`, `namedAccount`: transfer pairing, the same money in two places ([how it works](../../docs/pairing.md)).
- `suggestSplits`, `looksLikeSplit`, `senderOf`, `senderMatch`, `rememberedAs`, `suggestPayback`, `fillShares`: who a To review card suggests: pre-ticked only after 2+ splits of the same merchant, more than half of your answered rows there, the rest by how often and how recently; money in from a name you told Tab the sender goes by (`senderNames`, [decision](../../docs/decisions/2026-12-31_sender_names.md)), else the one person named exactly as the row names them (`party`: a Venmo sender, the person in a Zelle row), their open shares newest first with nothing ticked (`fillShares` fills only what you tick, [decision](../../docs/decisions/2026-12-31_money_in_real_size.md)). Computed, never stored ([decision](../../docs/decisions/2026-12-30_review_cards.md)).

Tests: Z1 (`test/purity.test.ts`: lint refuses an un-awaited `fc.assert`, and an awaited failing property fails its test), E11 (`indexLedger` answers as the scanning lookups do; `check` reads its rows a few times, never once per row), A1–A5, B1–B5, C1–C16, D1–D8, G2, G15, G16, G18 (untouched rows and your start date, at random too), H2–H5, J7 (the bar and a list's totals), P30–P31 (each row adds what the totals count, at random too), M1–M2 (suggestions), Y1–Y4 (Insights: every breakdown adds up to your spend, at random too), Q1–Q4 (rows you add: the worked example, and 2,000 random ledgers where adding one never moves your spend or total paid), O1–O4 (undoing a link, at random too), and the math of E2 and E5, named by case ID in `test/`.
