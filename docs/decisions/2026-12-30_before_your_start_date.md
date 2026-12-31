# One table for untouched money in; before your start date it stays quiet (2026-12-30)

**Decided by:** Ben ("everything should be just ignored and kept as is by bank unless we go in and manually edit"), with the orchestrator's corrections; built by the before-start builder agent, 2026-12-30

## Decision

An untouched row's type (`asIsType` in `packages/ledger`) follows **one rule for every row**. The start date changes only one thing: what money in that could be a person does.

**Money out** is exactly what it was. It's a Transfer when the bank says it's your own money moving (a card payment, savings, investments: [Dec 29](2026-12-29_default_types.md)), and Spending otherwise, on any date. A Venmo or Zelle to a friend, a car payment and a cash advance are all Spending.

**Money in** follows the `MONEY_IN` table. Plaid's finer words are matched first, then its main ones, and the first line that matches wins:

| The bank's words (Plaid) | Type, on any date | Why |
| --- | --- | --- |
| LOAN_PAYMENTS_CREDIT_CARD_PAYMENT, TRANSFER_IN_SAVINGS, TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS | Transfer | Your own money moving |
| TRANSFER_IN (any other kind) | could be a person | A Zelle or Venmo from a friend |
| LOAN_PAYMENTS (any other kind) | Transfer | A credit on the loan's own account: the payment arriving |
| LOAN_DISBURSEMENTS (cash advances, loans paid out) | Transfer | Borrowed money: not income, not a refund |
| INCOME | Income | A paycheck (from Zelle or Venmo by name: could be a person) |
| ENTERTAINMENT_CASINOS_AND_GAMBLING | Income | Winnings (matched before ENTERTAINMENT) |
| BANK_FEES, ENTERTAINMENT, FOOD_AND_DRINK, GENERAL_MERCHANDISE, GENERAL_SERVICES, GOVERNMENT_AND_NON_PROFIT, HOME_IMPROVEMENT, MEDICAL, PERSONAL_CARE, RENT_AND_UTILITIES, TRANSPORTATION, TRAVEL | Refund (lowers that category) | Money back from a merchant |
| Anything else, or no words | could be a person | Tab doesn't guess |

Money in **could be a person** (`mayBeAPerson`) when it fits any of these:
- it's on a Venmo account, whatever its words (Plaid files some friends' Venmos as INCOME),
- its words are TRANSFER_IN,
- its words are INCOME and its name says Zelle or Venmo,
- its words are unknown or missing.

What it does depends on the start date:
- **From your start date on,** it's a Payback that waits to be linked and asks in To review.
- **Before your start date,** it's quiet: Income where the bank says INCOME, otherwise a Transfer that counts nowhere. It's never "$X left", Not linked yet or in To review. You can still link it by hand (`canPayBack`), which makes it a Payback.

Money in that can't be a person keeps its type on any date, and it doesn't ask in To review while it still has that type.

A row from before your start date that you haven't edited (every edit of yours marks it reviewed; the sync's own pairing doesn't) is shown grey, "as the bank labeled it", and left out of "need a category". An old Zelle or Venmo stays linkable by hand while its type is still its quiet type (a Transfer, or Income for INCOME), whoever wrote that type: a category, a pair's own label, an unpair or a Transfer you pick all leave it linkable. Any other type takes it out: a Refund, or a Transfer on one filed as INCOME, whose quiet type is Income. Pairing still runs over all history.

## Why

Main's default ("money in is a Payback with nothing linked") listed Ben's two years of history as hundreds of unlinked paybacks. It also made card payments, car-loan credits, casino winnings and cash advances wait for a link after the start date. Only someone paying you back should ever ask. Deciding this in one table on every date fixes Home, Activity, People, To review and the pickers together. Old months then show the bank's view.

The kinds of old money in that this table had to place, as a long Chase and Venmo history has them: card payments arriving on the card, credits on a car loan's account, casino winnings, cash advances, a few merchant credits, friends' Venmos that Plaid files as INCOME, and many Venmos and Zelles paid to friends.

Invented fake data with every one of those kinds, over two years (`packages/fixtures`, G18), main → now:

| Year | Your spend | Income | Not linked yet |
| --- | --- | --- | --- |
| 2025 | $14,150.00 → $13,350.00 | $0.00 → $37,430.00 | (both years) 108 rows ($85,760.00) → none |
| 2026 (before the start date) | $14,150.00 → $13,350.00 | $0.00 → $37,430.00 | |

Spend drops only by the merchant credits. Money out (friends' Venmos and Zelles included) counts exactly as on main.

Rows you labeled before this change keep their labels. An old row you only gave a category kept the type it had then (a Payback for money in), so it still shows "$X left" until you set its type.

## Worked example

Your start date is Dec 1. In November, the $2,400.00 Acme Payroll and $400.00 Borgata winnings are Income, and a $12.40 Delta credit is a Refund in Travel. A $500.00 card payment arriving, a $412.00 Toyota Financial credit and a $250.00 cash advance count nowhere. A $27.00 Venmo from Sam filed as INCOME is Income. The $45.00 Venmo from Alex is a quiet Transfer, and the $18.00 Zelle to Jordan is $18.00 of spend.

On Dec 27, the same kinds behave this way: the Toyota credit is a Transfer and doesn't ask, and the $27.00 Venmo is a Payback in To review. You can still link Alex's November Venmo to his Los Tacos share by hand. It becomes a $45.00 Payback with $5.00 left.
