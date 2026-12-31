/**
 * The made-up December. Every name, account and amount here is fake; the
 * repo is public. Friends are Alex, Sam and Jordan; accounts are Chase
 * Checking ··0193, Chase Sapphire ··4821 and Venmo. Rows are plain bank
 * data, with no labels: each test or seed applies the labels its story needs.
 *
 * Ben connects on Dec 8; Tab starts for him a week before, on Dec 1, so
 * November rows are "as is" (before Tab).
 */
import type { Account, Category, Ledger, Person, Row, StartingBalance } from "@tab/ledger";

/** The day Tab starts for you: 7 days before you first connect (docs/decisions/2026-12-29_start_date.md). */
export const START_DATE = "2026-12-01";
/** The day the made-up December's first bank connects. */
export const CONNECTED_DATE = "2026-12-08";

export const people: Person[] = [
  { id: "alex", name: "Alex Chen" },
  { id: "sam", name: "Sam Park" },
  { id: "jordan", name: "Jordan Lee" },
];

/** Made-up Venmo usernames, for "Request $X on Venmo". Jordan has none, so his card shows it without the button. */
export const venmoHandles: Record<string, string> = { alex: "alex-chen-example", sam: "sam-park-example" };

export const accounts: Account[] = [
  { id: "checking", name: "Chase Checking", mask: "0193", kind: "checking" },
  { id: "sapphire", name: "Chase Sapphire", mask: "4821", kind: "credit" },
  { id: "venmo", name: "Venmo", mask: null, kind: "venmo" },
];

export const categories: Category[] = [
  { id: "restaurants", name: "Restaurants" },
  { id: "travel", name: "Travel" },
  { id: "groceries", name: "Groceries" },
  { id: "concerts", name: "Concerts" },
  { id: "entertainment", name: "Entertainment" },
  { id: "transfer", name: "Transfer" },
  { id: "income", name: "Income" },
  { id: "gifts", name: "Gifts" },
  { id: "fees", name: "Fees" },
  { id: "bars", name: "Bars" },
];

type Fields = Pick<Row, "id" | "accountId" | "amount" | "name" | "postedDate" | "bankCategoryId"> & Partial<Row>;
const row = (r: Fields): Row => ({ currency: "USD", pending: false, ...r });

export const rows: Row[] = [
  // Before Tab: kept as is, 100% yours in the bank's category (A3, G10, G11).
  row({ id: "nov-whole-foods", accountId: "sapphire", amount: -8640, name: "Whole Foods", postedDate: "2026-11-20", bankCategoryId: "groceries" }),
  row({ id: "nov-dinner", accountId: "sapphire", amount: -12000, name: "Via Carota", postedDate: "2026-11-22", bankCategoryId: "restaurants" }),

  // Tickets, $200: you $60, Alex $70, Sam $70 (C1); or four ways (B1, B3); or Alex $50, Sam $60 (C3).
  row({ id: "tickets", accountId: "sapphire", amount: -20000, name: "Ticketmaster", postedDate: "2026-12-03", authorizedDate: "2026-12-02", bankCategoryId: "entertainment" }),
  // Alex pays his $70 back on Dec 4; Sam pays Jan 2 (C1, H2).
  row({ id: "venmo-alex-tickets", accountId: "venmo", amount: 7000, name: "Alex Chen", postedDate: "2026-12-04", bankCategoryId: null }),
  row({ id: "venmo-sam-jan2", accountId: "venmo", amount: 7000, name: "Sam Park", postedDate: "2027-01-02", bankCategoryId: null }),

  // Dinner, $80: you $40, Alex $40 (C3, C10).
  row({ id: "dinner-tacos", accountId: "sapphire", amount: -8000, name: "Los Tacos No. 1", postedDate: "2026-12-10", bankCategoryId: "restaurants" }),
  // One $150 Venmo from Alex covering three shares: tickets (Alex $50, Sam $60) and dinner (Alex $40) (C3, C8).
  row({ id: "venmo-alex-150", accountId: "venmo", amount: 15000, name: "Alex Chen", postedDate: "2026-12-12", bankCategoryId: null }),
  // $110 by Zelle into Chase covering two people: Alex $50 + Sam $60 (C2, C11).
  row({ id: "zelle-alex-110", accountId: "checking", amount: 11000, name: "Zelle from Alex Chen", postedDate: "2026-12-14", bankCategoryId: null }),
  // Alex sends $160 when $150 is owed: "$10 left" (C5, C16).
  row({ id: "venmo-alex-160", accountId: "venmo", amount: 16000, name: "Alex Chen", postedDate: "2026-12-15", bankCategoryId: null }),
  // Alex as a person: $120 to his oldest shares (C10); $100 for his and Sam's (C15); $40 of $70 (C4).
  row({ id: "venmo-alex-120", accountId: "venmo", amount: 12000, name: "Alex Chen", postedDate: "2026-12-16", bankCategoryId: null }),
  row({ id: "venmo-alex-100", accountId: "venmo", amount: 10000, name: "Alex Chen", postedDate: "2026-12-17", bankCategoryId: null }),
  row({ id: "venmo-alex-40", accountId: "venmo", amount: 4000, name: "Alex Chen", postedDate: "2026-12-17", bankCategoryId: null }),
  // A Chase mobile deposit, linked like any other money in (C11).
  row({ id: "deposit", accountId: "checking", amount: 50000, name: "Mobile deposit", postedDate: "2026-12-18", bankCategoryId: null }),
  // A gift, "not a payback" (C14).
  row({ id: "venmo-jordan-gift", accountId: "venmo", amount: 2500, name: "Jordan Lee", postedDate: "2026-12-24", bankCategoryId: "gifts" }),

  // Carbone, $100 split 50/50 with Sam, then $40 refunded (G2).
  row({ id: "carbone", accountId: "sapphire", amount: -10000, name: "Carbone", postedDate: "2026-12-06", bankCategoryId: "restaurants" }),
  row({ id: "carbone-refund", accountId: "sapphire", amount: 4000, name: "Carbone refund", postedDate: "2026-12-09", bankCategoryId: "restaurants" }),

  // Lilia: $40 pending, split 2; posts as $48 with the tip (C7, E2).
  row({ id: "lilia-pending", accountId: "sapphire", amount: -4000, name: "Lilia", postedDate: "2026-12-18", authorizedAt: "2026-12-18T20:15:00-05:00", pending: true, bankCategoryId: "restaurants" }),
  row({ id: "lilia-posted", accountId: "sapphire", amount: -4800, name: "Lilia", postedDate: "2026-12-20", authorizedAt: "2026-12-18T20:15:00-05:00", bankCategoryId: "restaurants" }),

  // Two tabs at Death & Co the same night, $30 and $34, both pending and split with Sam. The bank drops both
  // and posts one $36 row without saying which it replaced: either could be it, so you pick (E4).
  row({ id: "bar-tab-a", accountId: "sapphire", amount: -3000, name: "Death & Co", postedDate: "2026-12-26", authorizedAt: "2026-12-26T22:10:00-05:00", pending: true, removed: true, bankCategoryId: "bars" }),
  row({ id: "bar-tab-b", accountId: "sapphire", amount: -3400, name: "Death & Co", postedDate: "2026-12-26", authorizedAt: "2026-12-26T23:40:00-05:00", pending: true, removed: true, bankCategoryId: "bars" }),
  row({ id: "bar-tab-posted", accountId: "sapphire", amount: -3600, name: "Death & Co", postedDate: "2026-12-28", authorizedDate: "2026-12-26", bankCategoryId: "bars" }),

  // Whole Foods, just you.
  row({ id: "whole-foods", accountId: "sapphire", amount: -8640, name: "Whole Foods", postedDate: "2026-12-08", bankCategoryId: "groceries" }),
  // Paying Jordan back for groceries: just label it Spending (phase 1).
  row({ id: "venmo-to-jordan", accountId: "venmo", amount: -3000, name: "Jordan Lee", postedDate: "2026-12-11", bankCategoryId: null }),

  // Sushi with Sam: the Venmo, and the Chase row that funded it. Same money (D1).
  row({ id: "venmo-sam-sushi", accountId: "venmo", amount: -3200, name: "Sam Park", postedDate: "2026-12-13", bankCategoryId: null, namedAccount: "Chase Checking ··0193" }),
  row({ id: "chase-venmo-sushi", accountId: "checking", amount: -3200, name: "VENMO PAYMENT", postedDate: "2026-12-13", bankCategoryId: "transfer" }),
  // Two $32 Venmos the same weekend, one Chase row: not paired, you pick (D4). Venmo didn't say which account paid.
  row({ id: "venmo-jordan-32", accountId: "venmo", amount: -3200, name: "Jordan Lee", postedDate: "2026-12-19", bankCategoryId: null }),
  row({ id: "venmo-alex-32", accountId: "venmo", amount: -3200, name: "Alex Chen", postedDate: "2026-12-20", bankCategoryId: null }),
  row({ id: "chase-venmo-32", accountId: "checking", amount: -3200, name: "VENMO PAYMENT", postedDate: "2026-12-21", bankCategoryId: "transfer" }),

  // The card payment: out of checking, into the card. Between my accounts (D3).
  row({ id: "card-payment-out", accountId: "checking", amount: -150000, name: "Payment to Chase card ending 4821", postedDate: "2026-12-22", bankCategoryId: "transfer" }),
  row({ id: "card-payment-in", accountId: "sapphire", amount: 150000, name: "Payment thank you", postedDate: "2026-12-22", bankCategoryId: "transfer" }),
  // A Venmo transfer to Chase, and the deposit it makes. Between my accounts, not income (D2).
  row({ id: "venmo-transfer-out", accountId: "venmo", amount: -20000, name: "Standard transfer to Chase", postedDate: "2026-12-23", bankCategoryId: "transfer", namedAccount: "Chase Checking ··0193" }),
  row({ id: "chase-venmo-transfer-in", accountId: "checking", amount: 20000, name: "VENMO TRANSFER", postedDate: "2026-12-24", bankCategoryId: "transfer" }),
  // A $1.75 instant transfer fee: its own row, under Fees (F5).
  row({ id: "venmo-fee", accountId: "venmo", amount: -175, name: "Instant transfer fee", postedDate: "2026-12-23", bankCategoryId: "fees" }),

  // 11:30pm New York time on Dec 31 (4:30am UTC on Jan 1), posted Jan 2: counts in December (H4).
  row({ id: "nye-bar", accountId: "sapphire", amount: -6500, name: "Bar Goto", postedDate: "2027-01-02", authorizedAt: "2027-01-01T04:30:00Z", bankCategoryId: "bars" }),
];

/**
 * Money in and transfers from November, before Tab starts on Dec 1 (G15–G19):
 * the kinds two years of real history is full of, with Plaid's own words
 * (`bankCategory`, `bankDetail`), as a loaded row has them. Kept out of `rows`
 * (the month Plaid's sandbox recording holds); tests add them to a December
 * user. Money in takes the type the bank's words give it (one table, any date), and none waits to be linked.
 */
export const beforeTabRows: Row[] = [
  // Income: a paycheck, and casino winnings.
  row({ id: "nov-paycheck", accountId: "checking", amount: 240000, name: "Acme Payroll", postedDate: "2026-11-13", bankCategoryId: "income", bankCategory: "INCOME", bankDetail: "INCOME_WAGES" }),
  row({ id: "nov-casino", accountId: "checking", amount: 40000, name: "Borgata", postedDate: "2026-11-14", bankCategoryId: null, bankCategory: "ENTERTAINMENT", bankDetail: "ENTERTAINMENT_CASINOS_AND_GAMBLING" }),
  // Money back from a merchant: a Refund, lowering November's travel.
  row({ id: "nov-delta-refund", accountId: "sapphire", amount: 1240, name: "Delta", postedDate: "2026-11-21", bankCategoryId: "travel", bankCategory: "TRAVEL", bankDetail: "TRAVEL_FLIGHTS" }),
  // Your own and borrowed money moving: a card payment arriving, a credit on the car loan, a cash advance. Transfers.
  row({ id: "nov-card-payment-in", accountId: "sapphire", amount: 50000, name: "Payment Thank You-Mobile", postedDate: "2026-11-16", bankCategoryId: null, bankCategory: "LOAN_PAYMENTS", bankDetail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  row({ id: "nov-auto-loan-credit", accountId: "checking", amount: 41200, name: "Toyota Financial", postedDate: "2026-11-17", bankCategoryId: null, bankCategory: "LOAN_PAYMENTS", bankDetail: "LOAN_PAYMENTS_OTHER_PAYMENT" }),
  row({ id: "nov-cash-advance", accountId: "sapphire", amount: 25000, name: "Cash advance", postedDate: "2026-11-18", bankCategoryId: null, bankCategory: "LOAN_DISBURSEMENTS", bankDetail: "LOAN_DISBURSEMENTS_CASH_ADVANCES" }),
  // Friends paying you, as Plaid sometimes files them: INCOME into Venmo, and INCOME into checking from Zelle by name.
  // Before Tab, quiet: Income, as the bank says. (From the start date on they'd be Paybacks that ask.)
  row({ id: "nov-venmo-sam-income", accountId: "venmo", amount: 2700, name: "Sam Park", postedDate: "2026-11-19", bankCategoryId: "income", bankCategory: "INCOME", bankDetail: "INCOME_OTHER_INCOME" }),
  row({ id: "nov-zelle-jordan-income", accountId: "checking", amount: 2200, name: "Zelle from Jordan Lee", postedDate: "2026-11-20", bankCategoryId: "income", bankCategory: "INCOME", bankDetail: "INCOME_OTHER_INCOME" }),
  // The card payment's checking side: pairs with the card's, both kept as the bank labeled them.
  row({ id: "nov-card-payment-out", accountId: "checking", amount: -50000, name: "Payment to Chase card ending 4821", postedDate: "2026-11-16", bankCategoryId: null, bankCategory: "LOAN_PAYMENTS", bankDetail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  // A Venmo from Alex with no category: counts nowhere, but you can still link it by hand.
  row({ id: "nov-venmo-alex", accountId: "venmo", amount: 4500, name: "Alex Chen", postedDate: "2026-11-24", bankCategoryId: null }),
  // A Zelle in: quiet as a Transfer. A Zelle to a friend: Spending, as on any date.
  row({ id: "nov-zelle-sam", accountId: "checking", amount: 2500, name: "Zelle from Sam Park", postedDate: "2026-11-25", bankCategoryId: null, bankCategory: "TRANSFER_IN", bankDetail: "TRANSFER_IN_ACCOUNT_TRANSFER" }),
  row({ id: "nov-zelle-to-jordan", accountId: "checking", amount: -1800, name: "Zelle payment to Jordan Lee", postedDate: "2026-11-26", bankCategoryId: null, bankCategory: "TRANSFER_OUT", bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
];

/** A debt from before Tab: Alex owes $40 (G12). */
export const startingBalances: StartingBalance[] = [
  { id: "alex-before-tab", person: "alex", amount: 4000, date: "2026-11-30" },
];

/** The whole December as a ledger with nothing labeled yet. */
export const december: Ledger = { rows, labels: {}, people, startingBalances, settlements: [] };
