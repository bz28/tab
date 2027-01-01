# Transfer pairing

The same money often shows up twice: a Venmo to Sam and the Chase row that paid for it, a card payment out of checking and into the card, a move from Chase to Citi or to savings. Three rules (`venmo`, `card`, `own`); a pending row is a candidate like any other. Transfer pairing finds those by exact rules (rule 5) so each counts once. It never guesses: when two rows could match, you pick. Why the rules are what they are: [the decision](decisions/2026-12-29_transfer_pairing.md).

```mermaid
flowchart LR
  S["syncItem: rows written<br/>(or findPairs, on demand)"] --> R["runPairingIn / runPairing<br/>in the sync's transaction, as you"]
  R --> F["findTransfers<br/>(@tab/ledger, pure)"]
  F -->|"exactly one match each"| P["pairTransfer, who: sync, all in one batch<br/>(applyChanges): one history entry per pair"]
  F -->|"two or more"| T["a tie: derived, never stored<br/>(recomputed on every load and change)"]
  T --> C["Tie card (PR 8):<br/>pickTie(row, pick or neither)"]
  P --> V["hidden row: Transfer, out of totals<br/>and out of To review (G9)"]
  U["Unpair, neither,<br/>or undo of Tab's pair"] --> A["kept apart:<br/>never paired again on its own (D7)"]
  R -->|"first: a side the bank dropped<br/>or replaced (D12), an old card rule (D9)"| X["unpair, who: sync<br/>(nothing kept apart for a dropped side;<br/>a pair you made on a pending side waits,<br/>turned around if that side counted, D15)"]
  X --> F
```

| Piece | Where | What it does |
| --- | --- | --- |
| `findTransfers`, `possibleMatches`, `namedAccount` | `packages/ledger/src/pairing.ts` | The rules: every possible match, then pairs (one match each) and ties (more) |
| `runPairingIn`, `runPairing` | `apps/web/src/lib/server/labels/write-path.ts` | The sync's run (`syncItem` calls `runPairingIn` in its own transaction, right after the rows): first the pairs that no longer hold come apart (a side the bank dropped or replaced, D12; a card pair an older rule made that the rule no longer allows, D9), then every pair the rules find, each through the write path in one batch (one entry each, the checks once); returns the ties left; running it twice changes nothing |
| `pickTie`, `unpair`, `pairTransfer`, `keepPair` | `apps/web/src/lib/labels/changes.ts` | Your side: pick a tie's match (or neither), unpair, pair by hand, keep a pair whose amounts came to differ |
| `pairQuestions`, `pairChecks` | `apps/web/src/lib/labels/pair-check.ts` | Pairs Tab asks about, derived on every read: two rows that now differ in amount and that you haven't kept at these amounts (D14, on the hidden row, at once), and a pair you made whose pending side the bank dropped and never posted (D15, on the side still here, 7 days after the drop, `transactions.removed_at`); `pairChecks` is what's asked now, `pairQuestions` every open one (an answer to it stands) |
| `turnPair` | `apps/web/src/lib/labels/changes.ts` | The sync's, in `runPairingIn`: a pair you made whose counted side the bank dropped while pending turns around at once, the dropped row hidden and its type, category and split carried to the side still here (`carryOver`), so the money counts once while it waits (D15) |
| `postedCandidates`, `countsTwice`, `postedAs`, `notPostedAs` | `apps/web/src/lib/labels/pair-check.ts`, `changes.ts` | What a dropped pending row you paired could have posted as, derived on every read (the pending rule's own `couldPostAs`, any words): asked at once on the posted row, both counting and both marked until you answer; It posted as this moves the pair to it, Not this one keeps them apart (D15) |
| `waitsForPosted` | `apps/web/src/lib/labels/pair-check.ts` | A pair with a pending side the bank dropped and no posted side taken back: the sync keeps it when you made it, the write path's checks let it be, and D15 asks about it |
| `findPairs`, `pickTie` | `apps/web/src/lib/server/labels/actions.ts` | The server actions the screens call |
| `transactions.named_account`, `labels.apart` | `packages/db` | The account a Venmo row names (as the provider sent it), rows kept apart |
| `accountKind` | `apps/web/src/lib/server/plaid/kind.ts` | Which account is Venmo: by its login's Plaid institution (`ins_132083`), since Plaid sends Venmo as depository / checking. The ledger's loader and the Accounts screen both read it |

What the screens read: each row's `tie` (its possible matches) and `pairedWith` in `readTab`; a row with a tie can't be marked ✓ until you pick.

Performance: the rules index rows by size and day; on made-up data, 3,000 rows take about 14 ms and 6,000 about 50 ms (they run on every load and change). A run that makes many pairs at once (the day Tab learned which login is Venmo: a year of pairs) is one batch: the whole-state checks run once, not once per pair, so 237 pairs over 3,150 rows take under a second and about 30 queries for that login's sync (57 for the daily sync of both logins) (E11, [decision](decisions/2026-12-30_sync_speed.md)).

Tests: D1–D8, D11 and D13 in `packages/ledger/test/pairing.test.ts` (the rules) and `apps/web/src/lib/server/labels/pairing.test.ts` (real Postgres, the made-up December, with G9); D10 in `apps/web/src/lib/server/plaid/venmo-kind.test.ts` (Venmo as Plaid really sends it, through the sync); D11–D15 through the sync in `apps/web/src/lib/server/plaid/pairs-sync.test.ts` (two banks, a side dropped or re-sent, a side pending, amounts that differ, a pending side that never posts); D15's wait in `apps/web/src/lib/labels/pair-check.test.ts`, its card in `apps/web/src/components/activity/pair-check-card.test.tsx` and on screen in `apps/web/e2e/pair-check.spec.ts`.
