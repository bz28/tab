# lib/tab: what the screens know, and the one way to change it

The screens read rows, labels, categories and history from here, and change them only through `applyChange`, which writes a history entry every time so any change can be undone exactly. Every amount comes from `@tab/ledger`; it lives in the browser until PR 4 puts the same shapes behind the database.

```mermaid
flowchart LR
  S["Screen"] -->|change| St["store.change"] --> W["applyChange<br/>(checks, history)"] --> State["TabState"]
  State -->|useTabState| V["views.ts<br/>rowView · filterRows"] --> S
  L["@tab/ledger<br/>(the money math)"] --> V
  F["@tab/fixtures<br/>(the fake December)"] --> State
```

- `state.ts`: `applyChange` (the write path), `undo`, `canUndo`, `receiveRows` (new bank rows land in To review), `historyOf`.
- `views.ts`: what a row shows (`rowView`, `badgesOf`), the filters (`filterRows`, kept in the address bar), To review's count.
- `store.tsx`: the `TabStore` interface the screens use, kept in memory for now (PR 4 replaces it).
- `sample.ts`: the fake December from `@tab/fixtures`, with a few rows already split, linked and paired.

Tests: G1, G3–G10, G13, J6, and the "counts as reviewed" half of G11 (its split half comes with Split in PR 9) in `state.test.ts`; the screens in `apps/web/e2e/activity.spec.ts`.
