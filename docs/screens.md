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
