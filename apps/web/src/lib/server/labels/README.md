# The one write path

Every change to what you decided about your money (a type, a category, a note, a split, a link, paid in cash, on me, a transfer pair, a review mark, a category or person edit, a starting balance) goes through one function, `change`. It refuses anything that would break the money rules, and it writes history every time, so any change can be undone exactly. The database doesn't check that shares add up or that links fit their payment; this path does.

```mermaid
flowchart LR
  A["typed action<br/>(authedAction)"] --> C["change(db, you, who, input)"]
  C --> Z["shape check (zod)"]
  Z --> T["one transaction, as you:<br/>lock, loadState"]
  T --> P["plan with @tab/ledger<br/>(lib/labels/changes.ts)"]
  P --> K["check() + invalid()"]
  K -->|"a problem"| R["refused, in words<br/>nothing written"]
  K -->|"sound"| D["diff → patches<br/>(before, after)"]
  D --> W["persist patches<br/>+ one label_events row"]
```

- **Slots and patches.** Everything you decide is a slot: a row's labels, its review mark, note, pair or what came loose; a category, a bank mapping, a person (with their Venmo username), a starting balance, a payment another way (its day, how and note; its pieces are cash settlements tagged with its id, and it goes when its last piece does); one settlement (a link, cash or on-me on one share). A change is planned as a new state; the slots that differ become its patches, stored whole in the history row's `before` and `after`. Undo writes the befores back only if every slot is still as the change left it, and is checked like any change.
- **Ownership.** The state holds only your rows (row-level security, plus `user_id = you` on every query), so another user's id is "isn't here". New ids are made on the server.
- **In bulk.** The checks run over your whole state (every row, link and refund), twice per change, so the sync's many changes (a year of Venmo pairs, labels moving to new versions) go through `applyChanges`: the same entries and end state as one at a time, with the checks once on the result. If the result would break a rule, each change is checked on its own, so only the bad one is refused (E12).
- **What came loose** (a payback whose share went away, a refund whose charge changed) is returned and stored on the row it came from (`labels.loose`), so screens can flag it. Touching that row again clears it; so does settling the share a loose link named (link, paid in cash, on me), and `dismissLoose` answers one flag on its own ("It's handled").

| File | What it does |
| --- | --- |
| `../../labels/` | Pure: what the sheets show (`sheets.ts`), `TabState` and slots (`state.ts`), every `Change` and its plan (`changes.ts`), `applyChange` / `undoEntry` (`apply.ts`), refusals in words (`words.ts`), the input's shape (`schema.ts`) |
| `write-path.ts` | `change`, `undo`, `history`; `preview` plans and checks a change exactly as `change` would and writes nothing (the sheets' live amounts and refusals); `changeIn` runs a change inside a transaction already open as you (the bank sync's fee mapping, [plaid/](../plaid/README.md)); `changesIn` runs many of the sync's changes there in one batch (`carryOver`, `pairTransfer`, `unpair`: `applyChanges` plans each in turn and gives each its own entry and time, then runs the checks over the whole state once; the net patches are written together, with who made each pair worked out change by change (`pairOwners` in `persist.ts`), and every history row in one insert); `runPairing` / `runPairingIn`: transfer pairing, as one such batch, who "sync", one entry per pair ([pairing](../../../../../../docs/pairing.md)) |
| `load.ts`, `persist.ts` | Postgres → state; patches → tables. `load.ts` works out what's derived on every read: your start date (7 days before your first connection, `startDateFor`) and each row's `beforeTab`, Plaid's finer category (`bankDetail`, from the raw JSON in the database), and each untouched row's category from the bank map (finer words first, `bankCategoryOf`) |
| `read.ts` | `readTab`: rows with labels, To review (a transfer tie or a pending row to pick, E4, holds a row there; never a row from before Tab, nor untouched money the bank's words place for good: a card payment, a loan credit, a paycheck, a merchant's refund), the open questions (`ties`, `pendingPicks`), and every total from the ledger (`totals`, `owedToYou`, person cards, "$X left"), and whether each row can pay shares back (`canPayBack`: an old transfer in can, by hand); `readState` for the sheets |
| `sheets.ts` | What the Split, Link, share and People pages read, as you: built by `../../labels/sheets.ts` (`rowSheet`, `openShares`, `moneyInFor`, `shareSheet`, `personSheet`, `peopleList`) |
| `actions.ts` | One server action per change, plus `pickPending` (E4), `preview`, `undo`, `history`, `readTab` |
| `defaults.ts` | `ensureDefaultCategories` / `addDefaultCategories`: Tab's starting categories (`../../labels/default-categories.ts`) as one `addDefaultCategories` change, as the sync, once per user (sign-up, the first sync, `pnpm --filter @tab/web categories:backfill`), never over yours ([decision](../../../../../../docs/decisions/2026-12-29_default_categories.md)) |
| `december.ts` | Loads the made-up December into a fake user (`pnpm --filter @tab/web seed:december`, `SEED_EMAIL` to pick the account; `pnpm --filter @tab/web demo` loads it into each new account): rows as the bank first sent them, the labels, then `bankDrops` marks the rows the bank later dropped (E4's two pending bar tabs) |

Tests (real Postgres, the fake December): E12 in `batch.test.ts`; C1–C16, B3, G1–G13, A2 in `write-path.test.ts`; D1–D8 and G9 in `pairing.test.ts`; the sheets and `preview` (B3, C6, C10–C13, C15, H3, and links refused on a paired transfer) in `sheets.test.ts`; I1 for every action in `actions.test.ts`; E4 as the screens read it in `pending-pick.test.ts`; G15–G20 (untouched money in by one table; before your start date quiet: Home, Activity, To review, the pickers, totals) in `before-tab.test.ts`.

Categories (P20–P25, [decision](../../../../../../docs/decisions/2026-12-31_archived_categories_and_the_bank.md)): the bank map never points at an archived category (`invalid` refuses it). `archiveCategory` takes the ones under a parent along both ways, and moves the bank categories landing in them to `bankTo` (No category by default) in the same change; `mapBankCategory` and `mergeCategory` refuse an archived target; `unmapArchived` (in `defaults.ts`, run by the sync before rows land and by `categories:backfill`) moves a map from before the rule to No category, as the sync. Tests: `categories.test.ts`.

Editing a row (P1–P12, [decision](../../../../../../docs/decisions/2026-12-31_editing_a_row.md)): `setType` with `unpair` takes a paired row out of its pair and retypes it in one change; `typesFor` (`../../labels/changes.ts`) is the one list of types the screen offers and `setType` accepts; `refundChoices` / `pairChoices` (`../../labels/sheets.ts`) are the plain lists for Refund of which charge and Same money as. Tests: `editing.test.ts`.

A friend's Venmo username (P35, `home-numbers.test.ts`): `setVenmoHandle` on the person's slot, checked by `venmoUsername` (`lib/venmo.ts`: letters, numbers, - and _, 5 to 30, a leading @ dropped; "" clears it), so it has history and Undo like any change; `load.ts` reads it with the person, `read.ts` hands Home its `venmoHandles` from the state ([decision](../../../../../../docs/decisions/2026-12-31_home_numbers_open_their_rows.md)).

People and money in (N1–N11, [decision](../../../../../../docs/decisions/2026-12-30_people_and_money_in.md)): `createPerson` (with `owes`, a starting balance in the same change) is the one way someone new is made, by People's + Add person and by `paidBackFor` for a sender Tab doesn't know; `deletePerson` only for someone nothing mentions; `paidAnotherWay` / `removeCashPayment` for Paid me back · Cash or Other. Tests: `people.test.ts`.
