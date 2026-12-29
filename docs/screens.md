# Screens

Each screen, what it's for, and how you move through it. Screenshots come from the Playwright run (`UPDATE_DESIGN_SHOTS=1 pnpm --filter @tab/web test:e2e`), on the fake December.

## Activity, a row, Categories (PR 8)

Activity is every row, newest first, with To review as one of its views. A row's own screen changes its type, category and note and shows its shares, links and history; Categories is where you rename, nest, merge, archive and map the bank's categories. Everything shown is your saved data, and every change goes through the one write path.

```mermaid
flowchart LR
  A["Activity<br/>All · To review · Transfers · $X left"] -->|tap a row| R["Row<br/>type · category · note · history"]
  A -->|✓ Looks right| A
  A -->|pick the match| T["Same money: which one?"]
  R -->|+ New| C["Categories"]
  Acc["Accounts"] --> C
  R & C & A -->|every change| W["one write path → history → Undo"]
```

- **Activity** (`/activity`): search, filters (account, dates, type, category, person) and four views, kept in the address so Back returns to the same list. Laptop keys: J/K move, Enter ✓ in To review (opens elsewhere), O opens, S goes to shares.
- **Row** (`/activity/[rowId]`): type, category (with the bank's guess), note, shares, links, the same-money pair, and history with Undo. Split arrives in PR 9.
- **Categories** (`/accounts/categories`): one sheet per category for name, color, parent, merge and archive; "From your bank" maps the bank's words to yours for rows that arrive later.

Tests: G1, G3–G10, G13 (screen parts), the "counts as reviewed" half of G11 (its split half comes with Split in PR 9), J3, J6, J8 in `apps/web/e2e/activity.spec.ts` (each test on a fresh made-up December).

| | Phone | Laptop |
| --- | --- | --- |
| To review | ![](design/activity-review-phone.png) | ![](design/activity-review-laptop.png) |
| Pick the match | ![](design/transfer-tie-phone.png) | ![](design/transfer-tie-laptop.png) |
| A row | ![](design/row-split-phone.png) | ![](design/row-split-laptop.png) |
| A row, after a change | ![](design/row-detail-phone.png) | ![](design/row-detail-laptop.png) |
| Categories | ![](design/categories-mapping-phone.png) | ![](design/categories-mapping-laptop.png) |
| Dark | ![](design/activity-dark-phone.png) | ![](design/row-split-dark-laptop.png) |

## Home (PR 10)

Home is what a period really cost you and what's waiting for you, the screen you see most. Month is the default (this month, New York time); Quarter, Year and Custom sit beside it, with arrows to step back and forward. Every number is the ledger's, and each one opens what's behind it.

```mermaid
flowchart LR
  H["Home<br/>‹ December 2026 ›<br/>Month · Quarter · Year · Custom"]
  H -->|your spend, total paid, See all| A["Activity for the period<br/>(its rows add up to the same)"]
  H -->|a category| C["Activity for that category and period"]
  H -->|To review| R["Activity · To review"]
  H -->|"$X left"| L["Activity · $X left"]
  H -->|Owed to you · today| P["People (PR 9)"]
  H -->|a recent row| Row["The row"]
  H -->|no bank yet: Connect a bank| Acc["Accounts"]
```

- **The numbers:** your spend, large; total paid and paid for others beside it (total paid = your spend + paid for others), each with its ⓘ. Pending charges count and are said so ("Includes $20 pending").
- **By category:** your spend by category in one bar, subcategories rolled into their parent, the top 5 and Other. A category opens Activity filtered to it and the period; Activity shows what its rows add up to, the same number.
- **Tiles:** To review (its count), Owed to you · today (a balance as of today, the same whatever period you look at; opens People), and "$X left" when any payment has money not linked yet.
- **Recent:** the period's newest rows with their badges; See all opens the period in Activity.
- **Before Tab:** a period before you connected says it's as the bank labeled it; one that straddles the day says some of it is as is.
- **No bank connected:** one line and Connect a bank, which opens Accounts.

The period lives in the address (`/?p=quarter&from=2026-10-01`, `/?p=custom&from=2026-11-15&to=2026-12-10`; plain `/` is this month), so Back and a shared link land on the same numbers.

Tests: J7, H2, H4, H5, the screen part of H1 and G10 in `apps/web/e2e/home.spec.ts`; the period's rules in `src/lib/tab/period.test.ts`; the bar's math in `packages/ledger/test/totals.test.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Before (placeholder) | ![](design/before-home-phone.png) | ![](design/before-home-laptop.png) |
| December | ![](design/home-december-phone.png) | ![](design/home-december-laptop.png) |
| Dark | ![](design/home-december-dark-phone.png) | ![](design/home-december-dark-laptop.png) |
| No bank yet | ![](design/home-empty-phone.png) | ![](design/home-empty-laptop.png) |
