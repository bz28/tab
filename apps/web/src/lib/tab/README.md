# lib/tab: the screens' window onto your saved data

The screens read what the server read for you (`readTab`: rows with labels, To review, every total from the ledger) and send each change through the write path's server actions, which check it, save it and write history. After every saved change the store reads everything again, so the screens always show what was saved.

```mermaid
flowchart LR
  L["(app)/layout<br/>readTab (as you)"] --> St["TabStore (store.tsx)"]
  S["Screen"] -->|change / undo| A["server actions<br/>(lib/server/labels)"] --> W["the one write path"]
  A -->|saved| St -->|useTabView| V["views.ts<br/>rowView · filterRows"] --> S
```

- `failed.ts`: why a save failed, in words ("Sign in again to save that" when the session has ended), for the store and the sheets.
- `store.tsx`: `TabStore` (`change`, `pickPending` for E4's pick, `undo`, `history`, To review's drafts through one queue (`saveDraft`, `clearDraft`, `previewConfirm`, `confirm`), and the latest view), `TabProvider`, `useTabView`. The Split, Link and share sheets (`components/sheets/`) save through the same actions and then `router.refresh()`; the layout's new `readTab` is read into the page's one store (`replace`: everything is replaced, and To review's drafts are read again through its queue), so a row's screen shows their changes when you go back. Changes made elsewhere (a Plaid ping, the daily sync, another tab) arrive the same way: `components/app-shell/live-data.tsx` polls a stamp and refreshes when it moves (L1).
- `home.ts`, `period.ts`: what Home shows for a period (`homeView`: the ledger's totals, the category bar and the groups in Other, owed to you today and who owes it (what for, their Venmo username for Remind, the oldest open share), "$X left" as an amount on how many payments, payments that need a category, recent rows) and the period in the address (`?p=quarter&from=2026-10-01`), its arrows and its name; `countedHeading`: the line over Activity when it lists one of Home's numbers.
- `review.ts`: To review as a queue of drafts: every card left and where it stands (`reviewQueue`: to do, drafted, look again), the one count every screen shows (`queueCounts`), which card is next or before (`nextCard`, `previousCard`, `firstCard`), Home's bar (`reviewBar`), and what each draft will do in the summary's words (`draftLine`, and `needs`: the drafted split a payback depends on). The suggestions themselves are `@tab/ledger`'s; the drafts are the server's (`TabView.drafts`).
- `views.ts`: what a row shows (`rowView`, `badgesOf`), the filters kept in the address (`filterRows`; `category=none` is spending with no category to sort; `counts=yourSpend|totalPaid|paidForOthers|pending` keeps exactly the rows that add to one of Home's numbers, by the ledger's `rowTotals`; `groups=` the rows whose your spend is in Home's category groups, for No category and Other), To review's count, and history's `canUndo` / `isUndone`.

Tests: `views.test.ts`, `period.test.ts`, `review.test.ts`, P32–P36 in `../server/labels/home-numbers.test.ts` (each number's list is exactly its rows), P37–P39 in `apps/web/e2e/home-numbers.spec.ts`, (M3, M4, R4, R7, R8); the cards in `apps/web/e2e/review.spec.ts` (M5–M7, R1–R4, R8–R10); the screens in `apps/web/e2e/activity.spec.ts` (G1, G3–G10, G13, J3, J6, J8, the reviewed half of G11) and `apps/web/e2e/home.spec.ts` (J7, the screen parts of H1, H2, H4, H5, G10) and `split-link.spec.ts` (a row's screen after a sheet saves).
