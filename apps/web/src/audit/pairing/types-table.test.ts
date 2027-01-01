import { asIsType, canPayBack, mayBeAPerson, ME, type Ledger, type Row, type RowType } from "@tab/ledger";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { bankDetailOf } from "@/lib/server/labels/load";

/**
 * Audit: the money-in table of docs/decisions/2026-12-30_before_your_start_date.md, written out again from the doc
 * (not the code), checked against asIsType / mayBeAPerson over random Plaid words, account kinds, names and dates.
 */

// Plaid personal finance categories (v1 + v2 primaries and a spread of detailed ones).
const PRIMARIES = [
  "INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS", "LOAN_DISBURSEMENTS", "BANK_FEES", "ENTERTAINMENT", "FOOD_AND_DRINK",
  "GENERAL_MERCHANDISE", "HOME_IMPROVEMENT", "MEDICAL", "PERSONAL_CARE", "GENERAL_SERVICES", "GOVERNMENT_AND_NON_PROFIT",
  "TRANSPORTATION", "TRAVEL", "RENT_AND_UTILITIES", "OTHER",
] as const;
const DETAILS: Record<string, string[]> = {
  INCOME: ["INCOME_WAGES", "INCOME_SALARY", "INCOME_DIVIDENDS", "INCOME_INTEREST_EARNED", "INCOME_TAX_REFUND", "INCOME_UNEMPLOYMENT", "INCOME_RETIREMENT_PENSION", "INCOME_OTHER_INCOME", "INCOME_GIG_ECONOMY"],
  TRANSFER_IN: ["TRANSFER_IN_ACCOUNT_TRANSFER", "TRANSFER_IN_CASH_ADVANCES_AND_LOANS", "TRANSFER_IN_DEPOSIT", "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS", "TRANSFER_IN_SAVINGS", "TRANSFER_IN_OTHER_TRANSFER_IN", "TRANSFER_IN_TRANSFER_IN_FROM_APPS"],
  TRANSFER_OUT: ["TRANSFER_OUT_ACCOUNT_TRANSFER", "TRANSFER_OUT_SAVINGS", "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "TRANSFER_OUT_WITHDRAWAL", "TRANSFER_OUT_TRANSFER_OUT_FROM_APPS"],
  LOAN_PAYMENTS: ["LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "LOAN_PAYMENTS_CAR_PAYMENT", "LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT", "LOAN_PAYMENTS_MORTGAGE_PAYMENT", "LOAN_PAYMENTS_OTHER_PAYMENT"],
  LOAN_DISBURSEMENTS: ["LOAN_DISBURSEMENTS_CASH_ADVANCES", "LOAN_DISBURSEMENTS_OTHER_DISBURSEMENT"],
  ENTERTAINMENT: ["ENTERTAINMENT_CASINOS_AND_GAMBLING", "ENTERTAINMENT_MUSIC_AND_AUDIO", "ENTERTAINMENT_OTHER_ENTERTAINMENT"],
  FOOD_AND_DRINK: ["FOOD_AND_DRINK_COFFEE", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK_GROCERIES"],
  BANK_FEES: ["BANK_FEES_OVERDRAFT_FEES", "BANK_FEES_ATM_FEES", "BANK_FEES_OTHER_BANK_FEES"],
  OTHER: ["OTHER_OTHER"],
};
const OWN = ["LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "TRANSFER_IN_SAVINGS", "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS", "TRANSFER_OUT_SAVINGS", "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS"];
const MERCHANT = ["BANK_FEES", "ENTERTAINMENT", "FOOD_AND_DRINK", "GENERAL_MERCHANDISE", "GENERAL_SERVICES", "GOVERNMENT_AND_NON_PROFIT", "HOME_IMPROVEMENT", "MEDICAL", "PERSONAL_CARE", "RENT_AND_UTILITIES", "TRANSPORTATION", "TRAVEL"];
const is = (w: string | null, g: string) => w !== null && (w === g || w.startsWith(`${g}_`));

/** The doc's table: finer words first, then main ones; first line wins. */
function docLine(detail: string | null, primary: string | null): RowType | "person" {
  for (const w of [detail, primary]) {
    if (w === null) continue;
    if (OWN.includes(w)) return "Transfer";
    if (is(w, "TRANSFER_IN")) return "person";
    if (is(w, "LOAN_PAYMENTS")) return "Transfer";
    if (is(w, "LOAN_DISBURSEMENTS")) return "Transfer";
    if (is(w, "INCOME")) return "Income";
    if (is(w, "ENTERTAINMENT_CASINOS_AND_GAMBLING")) return "Income";
    if (MERCHANT.some((m) => is(w, m))) return "Refund";
  }
  return "person";
}
function docPerson(row: Row): boolean {
  if (row.amount <= 0) return false;
  const detail = row.bankDetail ?? null;
  const primary = row.bankCategory ?? null;
  const line = docLine(detail, primary);
  if (line === "Transfer" && [detail, primary].some((w) => w !== null && OWN.includes(w))) return false; // never your own money moving
  if (row.accountKind === "venmo") return true;
  if (line === "Income") return /\b(zelle|venmo)\b/i.test(row.name) && [detail, primary].some((w) => is(w, "INCOME"));
  return line === "person";
}
function docType(row: Row): RowType {
  if (row.amount < 0) return row.bankDetail && OWN.includes(row.bankDetail) ? "Transfer" : "Spending";
  if (docPerson(row)) {
    if (!row.beforeTab) return "Payback";
    // "Income where the bank says INCOME": the INCOME line itself, not the casino line.
    const saysIncome = [row.bankDetail ?? null, row.bankCategory ?? null].find((w) => w !== null && docLine(w, null) !== "person" || (w !== null && is(w, "TRANSFER_IN")));
    return saysIncome !== undefined && is(saysIncome, "INCOME") ? "Income" : "Transfer";
  }
  const l = docLine(row.bankDetail ?? null, row.bankCategory ?? null);
  return l === "person" ? "Payback" : l;
}

const arbRow = fc
  .record({
    amount: fc.integer({ min: -50000, max: 50000 }).filter((n) => n !== 0),
    primary: fc.option(fc.constantFrom(...PRIMARIES), { nil: null }),
    detailPick: fc.nat(20),
    kind: fc.constantFrom("checking", "credit", "venmo" as const),
    name: fc.constantFrom("Zelle from Alex Chen", "VENMO CASHOUT", "Acme Payroll", "Payment Thank You", "Delta refund", "Sam Park", "zelle payment to Jordan", "Borgata", "Interest"),
    beforeTab: fc.boolean(),
  })
  .map(({ amount, primary, detailPick, kind, name, beforeTab }): Row => {
    const details = primary ? (DETAILS[primary] ?? [`${primary}_OTHER`]) : [];
    const detailed = details.length ? details[detailPick % details.length]! : null;
    const detail = bankDetailOf(primary, detailed);
    return {
      id: "r",
      accountId: "a",
      amount,
      currency: "USD",
      name,
      postedDate: "2026-12-10",
      pending: false,
      bankCategoryId: null,
      bankCategory: primary,
      ...(detail ? { bankDetail: detail } : {}),
      accountKind: kind,
      beforeTab,
    };
  });

describe("audit: money-in table", () => {
  test("asIsType and mayBeAPerson follow the doc's table", () => {
    fc.assert(
      fc.property(arbRow, (row) => {
        expect(mayBeAPerson(row), JSON.stringify(row)).toBe(docPerson(row));
        expect(asIsType(row), JSON.stringify(row)).toBe(docType(row));
      }),
      { numRuns: 20000 },
    );
  });

  test("canPayBack: untouched money in that could be a person, from the start date on or before it while quiet", () => {
    fc.assert(
      fc.property(arbRow, (row) => {
        const ledger: Ledger = { rows: [row], labels: {}, people: [], startingBalances: [], settlements: [] };
        const t = asIsType(row);
        const expected = row.amount > 0 && (t === "Payback" || t === "Income" || (row.beforeTab === true && mayBeAPerson(row)));
        expect(canPayBack(ledger, row), JSON.stringify(row)).toBe(expected);
      }),
      { numRuns: 5000 },
    );
  });

  test("ME is exported (sanity)", () => expect(ME).toBe("me"));
});
