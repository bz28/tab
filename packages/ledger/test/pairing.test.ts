import { describe, expect, test } from "vitest";
import { addDays, asIsType, daysBetween, findTransfers, namedAccount, pairSides, possibleMatches, type Account, type Labels, type PairingInput, type Row } from "../src";

// A small made-up month: Chase Checking ··0193, Chase Sapphire ··4821, a second card ··7700, and Venmo.
const accounts: Account[] = [
  { id: "checking", name: "Chase Checking", mask: "0193", kind: "checking" },
  { id: "sapphire", name: "Chase Sapphire", mask: "4821", kind: "credit" },
  { id: "freedom", name: "Chase Freedom", mask: "7700", kind: "credit" },
  { id: "venmo", name: "Venmo", mask: null, kind: "venmo" },
];

type Fields = Pick<Row, "id" | "accountId" | "amount" | "name" | "postedDate"> & Partial<Row>;
const row = (r: Fields): Row => ({ currency: "USD", pending: false, bankCategoryId: null, ...r });
const input = (rows: Row[], more: Partial<PairingInput> = {}): PairingInput => ({ rows, accounts, labels: {}, settlements: [], pairs: {}, apart: {}, ...more });

const venmoSushi = (more: Partial<Row> = {}) => row({ id: "venmo-sushi", accountId: "venmo", amount: -3200, name: "Sam Park", postedDate: "2026-12-13", ...more });
const chaseVenmo = (more: Partial<Row> = {}) => row({ id: "chase-venmo", accountId: "checking", amount: -3200, name: "VENMO PAYMENT", postedDate: "2026-12-13", ...more });
const spending = (type: Labels["type"]): Labels => ({ type, categoryId: null, mode: "even", shares: [] });

describe("D1 a Venmo paid from a bank account and that bank's row", () => {
  test("D1 Venmo −$32 from Chase + Chase VENMO PAYMENT −$32: paired, the Chase row hidden", () => {
    const found = findTransfers(input([venmoSushi({ namedAccount: "Chase Checking ··0193" }), chaseVenmo()]));
    expect(found).toEqual({ pairs: [{ hidden: "chase-venmo", counted: "venmo-sushi", rule: "venmo" }], ties: {} });
  });

  test("D1 with no account named, a bank row that says Venmo is the evidence", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo()])).pairs).toEqual([{ hidden: "chase-venmo", counted: "venmo-sushi", rule: "venmo" }]);
  });

  test("D1 a named account must match: Venmo says Sapphire, the row is on checking → no pair", () => {
    expect(findTransfers(input([venmoSushi({ namedAccount: "Chase Sapphire ··4821" }), chaseVenmo()])).pairs).toEqual([]);
  });

  test("D1 a named account Tab doesn't have → no pair", () => {
    expect(findTransfers(input([venmoSushi({ namedAccount: "Bank of Elsewhere ··5555" }), chaseVenmo()])).pairs).toEqual([]);
  });

  test("D1 a bank row that doesn't say Venmo is never a match", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ name: "Sushi Nakazawa" })])).pairs).toEqual([]);
  });

  test("D1 a Venmo funded by a card pairs with the card's Venmo row", () => {
    const card = chaseVenmo({ id: "sapphire-venmo", accountId: "sapphire", name: "VENMO* SAM PARK" });
    expect(findTransfers(input([venmoSushi({ namedAccount: "Sapphire 4821" }), card])).pairs).toEqual([{ hidden: "sapphire-venmo", counted: "venmo-sushi", rule: "venmo" }]);
  });

  test("D1 amounts must match to the cent", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ amount: -3201 })])).pairs).toEqual([]);
  });

  test("D1 both money in is never one movement", () => {
    const venmoIn = venmoSushi({ amount: 3200 });
    expect(findTransfers(input([venmoIn, chaseVenmo({ amount: 3200, name: "VENMO CASHOUT" })])).pairs).toEqual([]);
  });

  test("D1 the counted Venmo keeps a split you made; a hidden row you split yourself is left alone", () => {
    const split: Labels = { type: "Spending", categoryId: null, mode: "even", shares: [{ person: "me", amount: -1600 }, { person: "sam", amount: -1600 }] };
    expect(findTransfers(input([venmoSushi(), chaseVenmo()], { labels: { "venmo-sushi": split } })).pairs).toHaveLength(1);
    expect(findTransfers(input([venmoSushi(), chaseVenmo()], { labels: { "chase-venmo": split } })).pairs).toEqual([]);
    expect(findTransfers(input([venmoSushi(), chaseVenmo()], { labels: { "chase-venmo": spending("Transfer") } })).pairs).toHaveLength(1);
  });

  test("D1 a category alone (or a bank-category mapping) on the bank row doesn't stop the pair", () => {
    const filed: Labels = { type: "Spending", categoryId: "restaurants", mode: "even", shares: [{ person: "me", amount: -3200 }] };
    expect(findTransfers(input([venmoSushi(), chaseVenmo()], { labels: { "chase-venmo": filed } })).pairs).toEqual([{ hidden: "chase-venmo", counted: "venmo-sushi", rule: "venmo" }]);
  });

  test("D1 a friend paying you on Venmo is never the other side of a bank Venmo debit, and a payment to a friend never a cash out", () => {
    const samPays = venmoSushi({ id: "sam-pays", amount: 3200, postedDate: "2026-12-12" });
    expect(findTransfers(input([samPays, chaseVenmo()]))).toEqual({ pairs: [], ties: {} });
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ amount: 3200, name: "VENMO CASHOUT" })]))).toEqual({ pairs: [], ties: {} });
  });

  test("D1 dropped rows and rows already paired stay out", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ removed: true })])).pairs).toEqual([]);
    const other = venmoSushi({ id: "venmo-other" });
    expect(findTransfers(input([venmoSushi(), other, chaseVenmo()], { pairs: { "chase-venmo": "venmo-other" } }))).toEqual({ pairs: [], ties: {} });
  });
});

describe("D2 a Venmo transfer to the bank and the deposit", () => {
  const out = (more: Partial<Row> = {}) => row({ id: "venmo-out", accountId: "venmo", amount: -20000, name: "Standard transfer to Chase", postedDate: "2026-12-23", ...more });
  const deposit = (more: Partial<Row> = {}) => row({ id: "chase-in", accountId: "checking", amount: 20000, name: "VENMO TRANSFER", postedDate: "2026-12-24", ...more });

  test("D2 Venmo −$200 to Chase + Chase VENMO TRANSFER +$200: paired, between my accounts", () => {
    expect(findTransfers(input([out({ namedAccount: "Chase Checking ··0193" }), deposit()])).pairs).toEqual([{ hidden: "chase-in", counted: "venmo-out", rule: "venmo" }]);
    expect(findTransfers(input([out(), deposit()])).pairs).toHaveLength(1);
  });

  test("D2 the Venmo side is a transfer too, so a label you put on it stops the pair", () => {
    expect(findTransfers(input([out(), deposit()], { labels: { "venmo-out": spending("Income") } })).pairs).toEqual([]);
  });

  test("D2 a deposit you linked to a share, or set to 'the rest is income', is left as you said", () => {
    const link = { kind: "link" as const, paymentRowId: "chase-in", share: { rowId: "tickets", person: "alex" }, amount: 20000 };
    expect(findTransfers(input([out(), deposit()], { settlements: [link] })).pairs).toEqual([]);
    const restIsIncome: Labels = { type: "Payback", categoryId: null, mode: "even", shares: [{ person: "me", amount: 20000 }], restIsIncome: true };
    expect(findTransfers(input([out(), deposit()], { labels: { "chase-in": restIsIncome } })).pairs).toEqual([]);
  });

  test("D2 money added to Venmo from the bank pairs the same way", () => {
    const topUp = out({ id: "venmo-in", amount: 5000, name: "Transfer from Chase" });
    const bankOut = deposit({ id: "chase-out", amount: -5000, name: "VENMO ADDFUNDS" });
    expect(findTransfers(input([topUp, bankOut])).pairs).toEqual([{ hidden: "chase-out", counted: "venmo-in", rule: "venmo" }]);
  });
});

describe("D3 a card payment from checking", () => {
  const paid = (more: Partial<Row> = {}) => row({ id: "card-in", accountId: "sapphire", amount: 150000, name: "Payment thank you", postedDate: "2026-12-22", ...more });
  const out = (more: Partial<Row> = {}) => row({ id: "checking-out", accountId: "checking", amount: -150000, name: "Payment to Chase card ending 4821", postedDate: "2026-12-22", ...more });

  test("D3 checking −$1,500 + Sapphire +$1,500 payment: paired, not spend", () => {
    expect(findTransfers(input([out(), paid()])).pairs).toEqual([{ hidden: "checking-out", counted: "card-in", rule: "card" }]);
  });

  test("D3 a refund on the card is not a payment", () => {
    expect(findTransfers(input([out(), paid({ name: "Carbone refund" })])).pairs).toEqual([]);
  });

  test("D3 a checking row that names another of your cards pays that card", () => {
    expect(findTransfers(input([out({ name: "Payment to Chase card ending 7700" }), paid()])).pairs).toEqual([]);
  });

  test("D3 a checking row that doesn't look like a payment is no match", () => {
    expect(findTransfers(input([out({ name: "Rent" }), paid()])).pairs).toEqual([]);
  });

  test("D3 two cards paid the same amount the same day, each naming its card: both pair", () => {
    const freedomIn = paid({ id: "freedom-in", accountId: "freedom" });
    const freedomOut = out({ id: "freedom-out", name: "Payment to Chase card ending 7700" });
    expect(findTransfers(input([out(), paid(), freedomOut, freedomIn])).pairs).toEqual([
      { hidden: "checking-out", counted: "card-in", rule: "card" },
      { hidden: "freedom-out", counted: "freedom-in", rule: "card" },
    ]);
  });
});

describe("D9 only a row that pays a card is a card payment (rows shaped like real ones)", () => {
  // Made-up rows in a real bank's shape: a +$300 "Payment Thank You-Mobile" on Sapphire ··4821, and checking's rows that day.
  const thanks = row({ id: "card-thanks", accountId: "sapphire", amount: 30000, name: "Payment Thank You-Mobile", postedDate: "2026-12-10" });
  const zelle = (id: string, to: string) => row({ id, accountId: "checking", amount: -30000, name: `Zelle payment to ${to} JPM99b7f2k1`, postedDate: "2026-12-10", bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER" });
  const otherCard = row({ id: "pay-8811", accountId: "checking", amount: -30000, name: "Payment to Chase card ending in 8811 12/10", postedDate: "2026-12-10" });
  const thisCard = row({ id: "pay-4821", accountId: "checking", amount: -30000, name: "Payment to Chase card ending in 4821 12/10", postedDate: "2026-12-10" });

  test("D9 Zelle payments to people and a payment to another card (not connected) are never this card's payment", () => {
    expect(possibleMatches(input([thanks, zelle("zelle-a", "ALEX CHEN"), zelle("zelle-s", "SAM PARK"), otherCard]))).toEqual([]);
  });

  test("D9 with the right card's payment among them, it pairs on its own: no tie with the Zelles", () => {
    expect(findTransfers(input([thanks, zelle("zelle-a", "ALEX CHEN"), zelle("zelle-s", "SAM PARK"), otherCard, thisCard]))).toEqual({
      pairs: [{ hidden: "pay-4821", counted: "card-thanks", rule: "card" }],
      ties: {},
    });
  });

  test("D9 a checking row the bank files as a credit card payment counts, even when its words don't say card", () => {
    const epay = row({ id: "epay", accountId: "checking", amount: -30000, name: "CHASE EPAY 0310", postedDate: "2026-12-10", bankDetail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
    expect(findTransfers(input([thanks, epay])).pairs).toEqual([{ hidden: "epay", counted: "card-thanks", rule: "card" }]);
  });

  test("D9 a checking row that only says payment (not card) is no match", () => {
    const rent = row({ id: "rent", accountId: "checking", amount: -30000, name: "Online payment to landlord", postedDate: "2026-12-10" });
    expect(possibleMatches(input([thanks, rent]))).toEqual([]);
  });

  test("D9 a Zelle on the card side is never a card payment either", () => {
    const zelleIn = row({ id: "zelle-in", accountId: "sapphire", amount: 30000, name: "Zelle payment from ALEX CHEN", postedDate: "2026-12-10" });
    expect(possibleMatches(input([zelleIn, thisCard]))).toEqual([]);
  });
});

describe("L4 asIsType: what the bank's words make an untouched row", () => {
  test("L4 a card payment, savings and investment moves are Transfers; a Zelle to a person stays Spending or Payback", () => {
    const r = (amount: number, bankDetail?: string) => row({ id: "x", accountId: "checking", amount, name: "x", postedDate: "2026-12-01", ...(bankDetail ? { bankDetail } : {}) });
    expect(asIsType(r(-30000, "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"))).toBe("Transfer");
    expect(asIsType(r(30000, "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"))).toBe("Transfer");
    expect(asIsType(r(-5000, "TRANSFER_OUT_SAVINGS"))).toBe("Transfer");
    expect(asIsType(r(5000, "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS"))).toBe("Transfer");
    expect(asIsType(r(-5000, "TRANSFER_OUT_ACCOUNT_TRANSFER"))).toBe("Spending");
    expect(asIsType(r(5000, "TRANSFER_IN_ACCOUNT_TRANSFER"))).toBe("Payback");
    expect(asIsType(r(-41200, "LOAN_PAYMENTS_CAR_PAYMENT"))).toBe("Spending");
    expect(asIsType(r(-100))).toBe("Spending");
  });

  test("G15 one table for money in, on any date; the start date only quiets money that could be a person", () => {
    const type = (amount: number, words: Partial<Row> = {}, beforeTab = false) =>
      asIsType(row({ id: "x", accountId: "checking", amount, name: "x", postedDate: "2026-11-01", beforeTab, ...words }));
    const is = (bankCategory: string, bankDetail?: string): Partial<Row> => ({ bankCategory, ...(bankDetail ? { bankDetail } : {}) });
    const both = (amount: number, words: Partial<Row> = {}) => [type(amount, words, false), type(amount, words, true)];
    // Never a person: the same type before and after the start date.
    expect(both(240000, is("INCOME", "INCOME_WAGES"))).toEqual(["Income", "Income"]);
    expect(both(240000, is("INCOME"))).toEqual(["Income", "Income"]);
    expect(both(41000, is("ENTERTAINMENT", "ENTERTAINMENT_CASINOS_AND_GAMBLING"))).toEqual(["Income", "Income"]);
    expect(both(70700, is("LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"))).toEqual(["Transfer", "Transfer"]);
    expect(both(5000, is("TRANSFER_IN", "TRANSFER_IN_SAVINGS"))).toEqual(["Transfer", "Transfer"]);
    expect(both(101500, is("LOAN_PAYMENTS", "LOAN_PAYMENTS_OTHER_PAYMENT"))).toEqual(["Transfer", "Transfer"]);
    expect(both(37500, is("LOAN_DISBURSEMENTS", "LOAN_DISBURSEMENTS_CASH_ADVANCES"))).toEqual(["Transfer", "Transfer"]);
    expect(both(1240, is("FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES"))).toEqual(["Refund", "Refund"]);
    expect(both(9200, is("TRAVEL", "TRAVEL_FLIGHTS"))).toEqual(["Refund", "Refund"]);
    expect(both(1999, is("GENERAL_MERCHANDISE"))).toEqual(["Refund", "Refund"]);
    // Could be a person: a Payback that asks from the start date on; before it, quiet (Income where the bank says INCOME).
    expect(both(5000, is("TRANSFER_IN", "TRANSFER_IN_ACCOUNT_TRANSFER"))).toEqual(["Payback", "Transfer"]);
    expect(both(4500)).toEqual(["Payback", "Transfer"]);
    expect(both(3300, { ...is("INCOME", "INCOME_OTHER_INCOME"), accountKind: "venmo" })).toEqual(["Payback", "Income"]);
    expect(both(1240, { ...is("FOOD_AND_DRINK"), accountKind: "venmo" })).toEqual(["Payback", "Transfer"]);
    expect(both(3000, { ...is("INCOME", "INCOME_OTHER_INCOME"), name: "Zelle from Jordan Lee" })).toEqual(["Payback", "Income"]);
    expect(both(3000, { ...is("INCOME"), name: "VENMO CASHOUT" })).toEqual(["Payback", "Income"]);
    expect(both(3000, { ...is("INCOME"), name: "Venmonica Payroll" })).toEqual(["Income", "Income"]);
    // Words Tab doesn't know (or a word only starting like one) could be anything: treated like no words.
    expect(both(100, is("OTHER", "OTHER_OTHER"))).toEqual(["Payback", "Transfer"]);
    expect(both(100, is("INCOMEX"))).toEqual(["Payback", "Transfer"]);
    // Money out is main's rule on every date: a Zelle or Venmo to a friend, a cash advance, a car payment are Spending.
    for (const words of [is("TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"), is("LOAN_DISBURSEMENTS", "LOAN_DISBURSEMENTS_CASH_ADVANCES"), is("LOAN_PAYMENTS", "LOAN_PAYMENTS_CAR_PAYMENT"), is("ENTERTAINMENT", "ENTERTAINMENT_CASINOS_AND_GAMBLING"), { accountKind: "venmo" as const }, {}]) {
      expect(both(-4100, words)).toEqual(["Spending", "Spending"]);
    }
    expect(both(-4100, is("LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"))).toEqual(["Transfer", "Transfer"]);
  });

  test("G14 addDays counts back across a month", () => {
    expect(addDays("2026-12-03", -7)).toBe("2026-11-26");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("D4 two candidates are a tie, never a guess", () => {
  const jordan = row({ id: "venmo-jordan", accountId: "venmo", amount: -3200, name: "Jordan Lee", postedDate: "2026-12-19" });
  const alex = row({ id: "venmo-alex", accountId: "venmo", amount: -3200, name: "Alex Chen", postedDate: "2026-12-20" });
  const chase = chaseVenmo({ id: "chase-32", postedDate: "2026-12-21" });

  test("D4 two $32 Venmos the same weekend, one Chase row: not paired, the Chase row asks which", () => {
    expect(findTransfers(input([jordan, alex, chase]))).toEqual({ pairs: [], ties: { "chase-32": ["venmo-jordan", "venmo-alex"] } });
  });

  test("D4 one Venmo, two Chase rows: the Venmo asks which", () => {
    const chase2 = chaseVenmo({ id: "chase-32b", postedDate: "2026-12-19" });
    expect(findTransfers(input([jordan, chase, chase2]))).toEqual({ pairs: [], ties: { "venmo-jordan": ["chase-32", "chase-32b"] } });
  });

  test("D4 a named account settles it: only the Venmo that names checking could be this row", () => {
    const fromBalance = { ...alex, namedAccount: "Venmo balance" };
    expect(findTransfers(input([jordan, fromBalance, chase])).pairs).toEqual([{ hidden: "chase-32", counted: "venmo-jordan", rule: "venmo" }]);
  });

  test("D4 a tie stays a tie whatever order the rows come in", () => {
    expect(findTransfers(input([chase, alex, jordan])).ties).toEqual({ "chase-32": ["venmo-alex", "venmo-jordan"] });
  });
});

describe("D5–D8", () => {
  test("D5 the bank row arriving a day after the Venmo pairs when it arrives", () => {
    const venmo = venmoSushi();
    expect(findTransfers(input([venmo])).pairs).toEqual([]);
    expect(findTransfers(input([venmo, chaseVenmo({ postedDate: "2026-12-14" })])).pairs).toHaveLength(1);
  });

  test("D6 same amount, 5 days apart: not paired; 3 days apart still pairs", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ postedDate: "2026-12-18" })])).pairs).toEqual([]);
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ postedDate: "2026-12-08" })])).pairs).toEqual([]);
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ postedDate: "2026-12-16" })])).pairs).toHaveLength(1);
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ postedDate: "2026-12-17" })])).pairs).toEqual([]);
  });

  test("D7 rows you kept apart are never paired again, either way round", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo()], { apart: { "chase-venmo": ["venmo-sushi"] } })).pairs).toEqual([]);
    expect(findTransfers(input([venmoSushi(), chaseVenmo()], { apart: { "venmo-sushi": ["chase-venmo"] } })).pairs).toEqual([]);
  });

  test("D7 keeping one candidate apart from a tie leaves the other one a match, not a pair for the other row", () => {
    const alex = row({ id: "venmo-alex", accountId: "venmo", amount: -3200, name: "Alex Chen", postedDate: "2026-12-13" });
    const found = findTransfers(input([venmoSushi(), alex, chaseVenmo()], { apart: { "chase-venmo": ["venmo-sushi", "venmo-alex"] } }));
    expect(found).toEqual({ pairs: [], ties: {} });
  });

  test("D8 a Venmo paid from your Venmo balance expects no bank row, even one that looks like it", () => {
    expect(findTransfers(input([venmoSushi({ namedAccount: "Venmo balance" }), chaseVenmo()]))).toEqual({ pairs: [], ties: {} });
  });
});

describe("D11 your own money between two of your bank accounts", () => {
  // A second bank, Citi Checking ··3344, and a Chase savings account ··5512.
  const banks: Account[] = [...accounts, { id: "citi", name: "Citi Checking", mask: "3344", kind: "checking" }, { id: "savings", name: "Chase Savings", mask: "5512", kind: "checking" }];
  const own = (rows: Row[], more: Partial<PairingInput> = {}) => findTransfers(input(rows, { accounts: banks, ...more }));
  const out = (more: Partial<Row> = {}) =>
    row({ id: "to-citi", accountId: "checking", amount: -100000, name: "Online transfer to Citi", postedDate: "2026-12-10", bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...more });
  const into = (more: Partial<Row> = {}) =>
    row({ id: "from-chase", accountId: "citi", amount: 100000, name: "Online transfer from Chase", postedDate: "2026-12-10", bankDetail: "TRANSFER_IN_ACCOUNT_TRANSFER", ...more });

  test("D11 $1,000.00 from Chase Checking to Citi Checking: paired, hidden on the side it left", () => {
    expect(own([out(), into()])).toEqual({ pairs: [{ hidden: "to-citi", counted: "from-chase", rule: "own" }], ties: {} });
    // The window and the way round are the same as every rule's.
    expect(own([out(), into({ postedDate: "2026-12-13" })]).pairs).toHaveLength(1);
    expect(own([out(), into({ postedDate: "2026-12-14" })]).pairs).toEqual([]);
    expect(own([out(), into({ amount: -100000, bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER" })]).pairs).toEqual([]);
    expect(own([out(), into({ amount: 99999 })]).pairs).toEqual([]);
  });

  test("D11 checking to savings pairs by the same rule", () => {
    const toSavings = out({ id: "to-savings", name: "Transfer to savings ··5512", bankDetail: "TRANSFER_OUT_SAVINGS", amount: -25000 });
    const atSavings = into({ id: "at-savings", accountId: "savings", name: "Transfer from checking", bankDetail: "TRANSFER_IN_SAVINGS", amount: 25000 });
    expect(own([toSavings, atSavings]).pairs).toEqual([{ hidden: "to-savings", counted: "at-savings", rule: "own" }]);
  });

  test("D11 two $1,000.00 arrivals for one move: a tie you pick, never a guess", () => {
    const second = into({ id: "from-chase-2", accountId: "savings", postedDate: "2026-12-11" });
    expect(own([out(), into(), second])).toEqual({ pairs: [], ties: { "to-citi": ["from-chase", "from-chase-2"] } });
  });

  test("D11 a Zelle (or another person's app) on either side never pairs, though the bank files it as a transfer", () => {
    for (const name of ["Zelle payment to Alex Chen", "VENMO PAYMENT", "Cash App transfer", "PAYPAL INST XFER"]) {
      expect(own([out({ name }), into()]).pairs, name).toEqual([]);
      expect(own([out(), into({ name })]).pairs, name).toEqual([]);
    }
  });

  test("D11 only rows the bank files as a transfer, out of one account and into another that isn't a card", () => {
    const { bankDetail: _, ...unfiled } = out();
    expect(own([unfiled, into()]).pairs).toEqual([]);
    expect(own([out({ bankDetail: "GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE" }), into()]).pairs).toEqual([]);
    expect(own([out(), into({ bankDetail: "INCOME_WAGES" })]).pairs).toEqual([]);
    // Cash out of an ATM and a check deposited are in the bank's transfer group, but aren't money between your accounts.
    expect(own([out({ name: "ATM WITHDRAWAL", bankDetail: "TRANSFER_OUT_WITHDRAWAL" }), into({ name: "MOBILE DEPOSIT", bankDetail: "TRANSFER_IN_DEPOSIT" })]).pairs).toEqual([]);
    expect(own([out(), into({ name: "MOBILE DEPOSIT", bankDetail: "TRANSFER_IN_DEPOSIT" })]).pairs).toEqual([]);
    expect(own([out({ name: "ATM WITHDRAWAL", bankDetail: "TRANSFER_OUT_WITHDRAWAL" }), into()]).pairs).toEqual([]);
    expect(own([out({ bankDetail: "TRANSFER_OUT_OTHER_TRANSFER_OUT" }), into({ bankDetail: "TRANSFER_IN_OTHER_TRANSFER_IN" })]).pairs).toEqual([]);
    expect(own([out(), into({ bankDetail: "TRANSFER_IN_CASH_ADVANCES_AND_LOANS" })]).pairs).toEqual([]);
    // Investments are your own money too.
    expect(own([out({ bankDetail: "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS" }), into({ bankDetail: "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS" })]).pairs).toHaveLength(1);
    expect(own([out(), into({ accountId: "checking" })]).pairs).toEqual([]);
    // Money in to a card is the card rule's (D3), with its own checks; Venmo is the Venmo rule's (D1, D2).
    expect(own([out(), into({ accountId: "sapphire" })]).pairs).toEqual([]);
    expect(own([out(), into({ accountId: "venmo" })]).pairs).toEqual([]);
    expect(own([out({ accountId: "venmo" }), into()]).pairs).toEqual([]);
  });

  test("D11 what the other rules leave alone, this one does too: a side you decided about, kept apart, or paired already", () => {
    expect(own([out(), into()], { labels: { "from-chase": { ...spending("Income"), shares: [] } } }).pairs).toEqual([]);
    expect(own([out(), into()], { apart: { "to-citi": ["from-chase"] } }).pairs).toEqual([]);
    expect(own([out(), into(), into({ id: "other" })], { pairs: { other: "to-citi" } }).pairs).toEqual([]);
  });

  test("D11 a card payment shaped like a transfer is paired once, by the card rule", () => {
    const pay = row({ id: "pay", accountId: "checking", amount: -50000, name: "CHASE CREDIT CRD AUTOPAY", postedDate: "2026-12-09", bankDetail: "TRANSFER_OUT_ACCOUNT_TRANSFER" });
    const paid = row({ id: "paid", accountId: "sapphire", amount: 50000, name: "Payment Thank You-Mobile", postedDate: "2026-12-09", bankDetail: "TRANSFER_IN_ACCOUNT_TRANSFER" });
    expect(possibleMatches(input([pay, paid], { accounts: banks }))).toEqual([{ hidden: "pay", counted: "paid", rule: "card" }]);
  });
});

describe("D13 a pending row pairs when the match is exact", () => {
  test("D13 the Chase row still pending: paired with its one Venmo, as a posted row would be", () => {
    expect(findTransfers(input([venmoSushi(), chaseVenmo({ pending: true })]))).toEqual({ pairs: [{ hidden: "chase-venmo", counted: "venmo-sushi", rule: "venmo" }], ties: {} });
  });

  test("D13 a pending checking side of a card payment pairs too", () => {
    const out = row({ id: "out", accountId: "checking", amount: -150000, name: "CHASE CREDIT CRD AUTOPAY", postedDate: "2026-12-09", pending: true });
    const paid = row({ id: "paid", accountId: "sapphire", amount: 150000, name: "Payment Thank You-Mobile", postedDate: "2026-12-09" });
    expect(findTransfers(input([out, paid])).pairs).toEqual([{ hidden: "out", counted: "paid", rule: "card" }]);
  });

  test("D13 a pending row with two possible matches is a tie, never a guess; a named account settles it", () => {
    const sam = venmoSushi();
    const alex = venmoSushi({ id: "venmo-alex", name: "Alex Chen", postedDate: "2026-12-14" });
    const pending = chaseVenmo({ pending: true });
    expect(findTransfers(input([sam, alex, pending]))).toEqual({ pairs: [], ties: { "chase-venmo": ["venmo-sushi", "venmo-alex"] } });
    const named = findTransfers(input([sam, alex, pending].map((r) => (r.id === "venmo-sushi" ? { ...r, namedAccount: "Chase Checking ··0193" } : r.id === "venmo-alex" ? { ...r, namedAccount: "Venmo balance" } : r))));
    expect(named).toEqual({ pairs: [{ hidden: "chase-venmo", counted: "venmo-sushi", rule: "venmo" }], ties: {} });
  });
});

describe("the pieces", () => {
  test("namedAccount reads the last four, else the whole name", () => {
    expect(namedAccount("Chase Checking ··0193", accounts)).toEqual({ kind: "account", id: "checking" });
    expect(namedAccount("bank account ending in 4821", accounts)).toEqual({ kind: "account", id: "sapphire" });
    expect(namedAccount("chase freedom", accounts)).toEqual({ kind: "account", id: "freedom" });
    expect(namedAccount("Chase", accounts)).toEqual({ kind: "unknown" });
    expect(namedAccount("Venmo balance", accounts)).toEqual({ kind: "balance" });
    expect(namedAccount("  ", accounts)).toEqual({ kind: "none" });
    expect(namedAccount(undefined, accounts)).toEqual({ kind: "none" });
  });

  test("daysBetween counts calendar days across months and years", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2027-01-02", "2026-12-30")).toBe(-3);
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
  });

  test("possibleMatches lists every candidate before counting", () => {
    const alex = row({ id: "venmo-alex", accountId: "venmo", amount: -3200, name: "Alex Chen", postedDate: "2026-12-13" });
    expect(possibleMatches(input([venmoSushi(), alex, chaseVenmo()]))).toHaveLength(2);
  });
});

describe("P. Pairing by hand", () => {
  const accounts = [
    { id: "checking", name: "Checking", mask: "1111", kind: "checking" as const },
    { id: "card", name: "Card", mask: "2222", kind: "credit" as const },
    { id: "savings", name: "Savings", mask: "3333", kind: "checking" as const },
    { id: "venmo", name: "Venmo", mask: null, kind: "venmo" as const },
  ];
  const r = (id: string, accountId: string, amount: number, postedDate = "2026-12-10") =>
    ({ id, accountId, amount, postedDate, currency: "USD", name: id, pending: false, bankCategoryId: null }) as const;

  test("P7 which side a pair made by hand hides: the row you start from when both go the same way, else the bank's beside a Venmo, else the side money left", () => {
    // The same payment seen twice: the transfer you start from is the copy; the other counts as what it is.
    expect(pairSides(r("t", "checking", -20000, "2026-12-05"), r("buy", "card", -20000, "2026-12-08"), accounts)).toEqual({ hidden: "t", counted: "buy" });
    expect(pairSides(r("v", "venmo", -3200), r("b", "checking", -3200), accounts)).toEqual({ hidden: "v", counted: "b" });
    // Between your accounts.
    expect(pairSides(r("b", "checking", 5000), r("v", "venmo", -5000), accounts)).toEqual({ hidden: "b", counted: "v" });
    expect(pairSides(r("v", "venmo", -5000), r("b", "checking", 5000), accounts)).toEqual({ hidden: "b", counted: "v" });
    expect(pairSides(r("in", "card", 30000), r("out", "checking", -30000), accounts)).toEqual({ hidden: "out", counted: "in" });
    expect(pairSides(r("out", "checking", -30000), r("in", "card", 30000), accounts)).toEqual({ hidden: "out", counted: "in" });
  });
});
