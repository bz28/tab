# @tab/ledger

Tab's money math: splits, links, refunds, tips, totals and who owes you, as plain functions on whole cents. It never reads the clock, files, the network or randomness, so every screen and total agrees to the cent and every rule can be tested.

```mermaid
flowchart LR
  L["Ledger<br/>bank rows + your labels + settlements"] --> F["a function<br/>(split, link, refund…)"]
  F -->|ok| N["new ledger<br/>+ anything that came loose"]
  F -->|can't save| E["the reason<br/>($10 gap, $10 over)"]
  N --> T["totals, person cards, owed to you"]
```

- `splitEven`, `splitCustom`, `justMe`, `notMine`, `addPerson`, `removePerson`: who each row is for.
- `linkToShares`, `linkToPerson`, `paidInCash`, `onMe`, `unlink`: how shares get paid back.
- `leftOnPayment`, `withMoneyLeft`, `setRestIsIncome`, `notPayback`: the "$X left" on money in.
- `applyRefund`, `carryOver`: refunds, and a pending row posting (tips).
- `totals`, `personCard`, `owedToYou`, `purchaseDate`: the numbers, by purchase day in your time zone (`totals` can be limited to a list's rows, so a filtered list adds up the same way).
- `spendGroups`: Home's category bar: subcategories rolled into their parent, the top few, and Other.
- `check`: every rule at once; empty means sound.
- `findTransfers`, `possibleMatches`, `namedAccount`: transfer pairing, the same money in two places ([how it works](../../docs/pairing.md)).

Tests: A1–A5, B1–B5, C1–C16, D1–D8, G2, H2–H5, J7 (the bar and a list's totals), and the math of E2 and E5, named by case ID in `test/`.
