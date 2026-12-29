import type { PlaidAccount, PlaidTransaction } from "./api";

/**
 * Plaid's data in Tab's shape. Pure: no database, no clock.
 *
 * Plaid sends amounts as JSON numbers in dollars, with money out POSITIVE.
 * Tab stores integer cents with money out NEGATIVE (rule 3, E10). The number
 * is read from its decimal text, so no float arithmetic ever touches money.
 */
export function plaidAmountToCents(amount: number): number {
  const text = String(amount);
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error("plaidAmountToCents: not a whole number of cents");
  const [, minus, dollars, fraction = ""] = match;
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error("plaidAmountToCents: too large");
  // Plaid's money out is positive; Tab's is negative. Never -0.
  const tab = minus ? cents : -cents;
  return tab === 0 ? 0 : tab;
}

function wholeCents(amount: number): number | null {
  try {
    return plaidAmountToCents(amount);
  } catch {
    return null;
  }
}

/** The day a row happened: when you bought it if the bank says, else when it posted. */
export const rowDay = (t: Pick<PlaidTransaction, "authorized_date" | "date">): string => t.authorized_date ?? t.date;

/** What Tab stores for a row, besides its account and version. `raw` is Plaid's JSON, untouched (rule 1). */
/**
 * A row Tab can't read is still stored, as sent, but marked: it needs your
 * attention, counts nowhere, and the Accounts screen names it. One odd row
 * never stops the rest of the sync, and nothing is rounded or guessed.
 */
export function rowFromPlaid(t: PlaidTransaction, startDay: string) {
  const iso = t.iso_currency_code;
  const currency = iso && /^[A-Z]{3}$/.test(iso) ? iso : null;
  const amountCents = wholeCents(t.amount);
  const needsAttention = currency === null ? "no currency" : amountCents === null ? "amount isn't whole cents" : null;
  return {
    provider: "plaid",
    providerTransactionId: t.transaction_id,
    amountCents: needsAttention ? null : amountCents,
    needsAttention,
    // ISO 4217's "no currency" when Plaid sends none (the row needs attention then).
    currency: currency ?? "XXX",
    authorizedDate: t.authorized_date ?? null,
    postedDate: t.date,
    pending: t.pending,
    pendingTransactionId: t.pending_transaction_id ?? null,
    merchant: t.merchant_name ?? t.name ?? null,
    counterparty: t.counterparties?.[0]?.name ?? null,
    bankCategory: bankCategory(t),
    authorizedAt: t.authorized_datetime ?? null,
    raw: t,
    beforeTab: rowDay(t) < startDay,
  };
}

/** Plaid's category for a row (its personal finance category), e.g. BANK_FEES. */
export const bankCategory = (t: PlaidTransaction): string | null => t.personal_finance_category?.primary ?? null;

/** An account as Tab stores it. Only the last four digits (mask) ever: Tab never asks Plaid for account numbers. */
export function accountFromPlaid(a: PlaidAccount) {
  const mask = a.mask && /^[0-9]{0,4}$/.test(a.mask) ? a.mask : null;
  return {
    plaidAccountId: a.account_id,
    name: a.name,
    officialName: a.official_name ?? null,
    mask,
    type: String(a.type),
    subtype: a.subtype ? String(a.subtype) : null,
    currency: a.balances.iso_currency_code ?? "USD",
  };
}
