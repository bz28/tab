# Rows you add: cash and other money your bank won't show (2026-12-31)

**Decided by:** Ben (option A, 2026-12-30); built by the feat/manual-rows PR's builder.

## Decision

- **+ Add** (on Activity, and beside Home's month on a laptop) adds a payment your bank won't show: which way the money went, the amount, the day (today unless you change it), what it was, how it was paid (Cash, or Other in your own words) and, for money out, a category. The sheet says it's for money your bank won't show; cards, banks and Venmo come in on their own.
- **It's a row of its own provider, "manual", on no account**, marked "Added by you · Cash" everywhere a row says where its money was. What you entered is its raw JSON (name, amount, date, how). Only these rows have **Change** and **Delete**; the bank's stay as it sent them (rule 1).
- **Every change goes through the one write path, with history.** A row you added is a slot of its own (`addedRow`), so Add, Change and Delete are changes like any other, checked and undoable. A change is the row's **next version**: a new row with the same provider id and version + 1, its labels, shares, links and note carried over by the same `carryOver` the bank's new versions use (an even split re-splits; a custom one spreads the difference and asks you to confirm). The old version is marked removed, never overwritten. Delete marks it removed and takes off what was on it in the same change (its split; paybacks linked to it come loose on the money they came from). Undo makes the version it puts back current again; an Undo that would leave a split, link or note on a version that's gone (you split it after adding it) is refused until you undo that newer change, by the write path's own check that everything sits on a row that's here. A row's history is every version's.
- **Option A, how it counts** (`countsInSpend` in `@tab/ledger`, the one place): a row you added adds nothing to your spend, total paid or paid for others, because that money already counted when it left your bank (the ATM withdrawal is your spend). Other people's shares of it count toward what they owe you; your own share adds nothing; On me on it changes nothing but what they owe. Money in you added pays shares back like any money in, and counts as income when it's Income.
- **It's only ever Spending, Income or a Payback** (`ADDED_ROW_TYPES`, held by `check`): never a Transfer (it's on no account, so it's never the same money as a bank row; pairing skips it and the write path refuses a pair with it) or a Refund, and nothing refunds it. Money out can't become money in by a change while it's split or linked.

## Why

Ben pays some things in cash and wants to split them and link the paybacks. Counting the cash dinner as spend too would count the same money twice (rule 5): it left his bank once, at the ATM. Option A keeps every total true to the bank statements and needs no new account. Versions instead of edits keep rule 1 for every row, so history shows what you said when, like the bank's own modifications ([Modified rows are new versions](2026-12-28_modified_rows.md)).

## Worked example

Chase shows an ATM withdrawal of −$200.00: your spend $200.00, total paid $200.00. You + Add "Dinner at Lupa", −$60.00, Cash, Dec 12, and split it evenly with Alex and Sam: Alex and Sam owe $20.00 each (owed to you +$40.00); your spend is still $200.00, total paid $200.00, paid for others $0.00. Alex Venmos $20.00 and you link it to his share: he owes $0.00, your spend still $200.00. You change the dinner to −$66.00: version 2 is stored, version 1 kept; the split re-splits to $22.00 each and Alex's $20.00 stays linked (he owes $2.00). Undo: version 1 is current again at $20.00 each.

## Moving to option B later

Option B is a Cash wallet: the ATM withdrawal is a Transfer into it, and cash purchases are your spend. It needs no rebuild:

- `countsInSpend` returns true for rows you added with how "Cash" (one function; every total, Activity's lists and Home's numbers read it through `rowTotals`).
- An ATM withdrawal (Plaid's TRANSFER_OUT_WITHDRAWAL) becomes your own money moving: one line in `OWN_MONEY_MOVES`, so untouched it's a Transfer that counts nowhere, and the cash counts once, when you spend it.
- If a wallet should show as an account (Accounts, Activity's filter), it's read in `load.ts` from rows you added with how "Cash", never stored on them, so no stored row changes.
- Existing rows you added stay as they are: their provider, versions and history don't change, only how they count.
