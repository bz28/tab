/**
 * "Request $X on Venmo": a link that opens Venmo with a request already
 * filled in (to whom, how much, a note), for you to check and send. Tab never
 * sends it. No link without a username, or for nothing owed.
 */
/** The note on every request Tab fills in: the same from Home's Remind and a friend's card, and no row names (Venmo notes can be public). */
export const REQUEST_NOTE = "From Tab: what's still open";

/**
 * A Venmo username as typed ("@alex-chen-example", with spaces around), the way Venmo writes it: letters,
 * numbers, - and _, 5 to 30 of them, a leading @ dropped. Null when it can't be one. The one check: what the
 * write path saves (`setVenmoHandle`) and what a request link is made for.
 */
export function venmoUsername(typed: string | null | undefined): string | null {
  const user = typed?.trim().replace(/^@/, "") ?? "";
  return /^[A-Za-z0-9_-]{5,30}$/.test(user) ? user : null;
}

export function venmoRequestUrl(handle: string | null | undefined, cents: number, note: string): string | null {
  const user = venmoUsername(handle);
  if (!user) return null;
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  // Dollars and cents with integer math: no floats touch money.
  const amount = `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
  const query = new URLSearchParams({ txn: "charge", recipients: user, amount, note });
  return `https://venmo.com/?${query.toString()}`;
}

