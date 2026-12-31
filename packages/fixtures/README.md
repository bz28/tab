# @tab/fixtures

The made-up December every test, seed and screenshot uses: Alex, Sam and Jordan; Chase Checking ··0193, Chase Sapphire ··4821 and Venmo. One shared month means the tests, the screens and Plaid's sandbox tell the same stories with the same numbers.

```mermaid
flowchart LR
  D["december.ts<br/>rows, people, accounts"] --> T["tests"]
  D --> S["seeds and Plaid sandbox"]
  D --> W["screens"]
```

- `december`: the whole month as a ledger, nothing labeled yet.
- `rows`: every row, each commented with the cases it serves. A row the bank later dropped is marked `removed` (E4's two pending bar tabs): the app loads it as first sent, labels it, then marks it removed, as a sync would.
- `beforeTabRows`: November's money in and transfers from before the start date (a paycheck, casino winnings, a merchant refund, a card payment, a loan credit, a cash advance, friends' Venmo and Zelle filed as INCOME, a Venmo and Zelles), kept out of `rows` (the month the sandbox recording holds); tests add them to a December user.
- `people`, `accounts`, `categories`, `startingBalances`, `START_DATE` (Dec 1, the day Tab starts: a week before `CONNECTED_DATE`, Dec 8).

Tests: `src/december.test.ts` runs A3, C1, C3, C10, G12, G2, E2, H2, H4 and G15–G19 (with `beforeTabRows`) on the month.
