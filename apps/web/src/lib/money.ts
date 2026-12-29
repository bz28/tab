/**
 * Formats integer cents for the screen, with no floats: dollars and cents are
 * split with integer math. Money out is negative and shows a minus sign (−).
 */
const symbols: Record<string, string> = { USD: "$" };

export type FormatCentsOptions = {
  /** Show "+" on money in. Off by default: a balance like "$215" carries no sign. */
  signed?: boolean | undefined;
  /** Leave off ".00" on whole dollars (big headline numbers). */
  wholeDollars?: boolean | undefined;
};

export function formatCents(cents: number, currency = "USD", options: FormatCentsOptions = {}): string {
  if (!Number.isSafeInteger(cents)) throw new TypeError(`Money must be whole cents, got ${cents}`);
  const abs = Math.abs(cents);
  const dollars = Math.trunc(abs / 100).toLocaleString("en-US");
  const rest = abs % 100;
  const amount = options.wholeDollars && rest === 0 ? dollars : `${dollars}.${String(rest).padStart(2, "0")}`;
  const symbol = symbols[currency] ?? `${currency} `;
  const sign = cents < 0 ? "−" : cents > 0 && options.signed ? "+" : "";
  return `${sign}${symbol}${amount}`;
}
