# Money that isn't spending, by the bank's category (2026-12-29)

**Decided by:** the first-real-data builder agent, from Ben's brief, 2026-12-29

## Decision

A row you never touched gets its type from the bank's finer category (`asIsType` in `packages/ledger`; money in now follows one table: [One table for untouched money in](2026-12-30_before_your_start_date.md)):

- **Transfer** (out of every total and out of To review): credit card payments on either side (LOAN_PAYMENTS_CREDIT_CARD_PAYMENT), and money to or from savings or investments (TRANSFER_IN/OUT_SAVINGS, TRANSFER_IN/OUT_INVESTMENT_AND_RETIREMENT_FUNDS).
- **As before** (Spending for money out, Payback for money in): everything else, including Plaid's general TRANSFER_IN/OUT_ACCOUNT_TRANSFER.
- **Other loan payments** (a car loan, a student loan) stay Spending, in Bills & utilities › Loan payments.

It's worked out on every read, like the category, so nothing is written and your own label always wins. Transfer pairing still runs first in spirit: a paired row is a Transfer either way; unpairing a card payment leaves it the Transfer the bank says it is.

## Why

Plaid files Zelle and Venmo to and from people under TRANSFER_*_ACCOUNT_TRANSFER, the same as moves between your own accounts. Calling those Transfers would hide what friends paid you back and what you paid them. Only the categories that can't be a person are safe to call your own money; for the rest, pairing (both sides in Tab: the own-accounts rule pairs a move between two of your banks, [transfer pairing](2026-12-29_transfer_pairing.md)) or you decide. A car payment is money gone, so it's spend; the loan's balance isn't Tab's business.

## Worked example

Dec 9 checking pays the card $500 and the card shows "Payment Thank You-Mobile" +$500: paired, both Transfers. Had only the card been connected, its +$500 would still be a Transfer, not a $500 "payback" asking to be linked. Dec 11's $40 "Zelle payment to Jordan Lee" stays Spending; Dec 10's $412 Toyota Financial counts as $412 of spend in Loan payments.
