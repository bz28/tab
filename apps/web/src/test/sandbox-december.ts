import { accounts, rows, START_DATE } from "@tab/fixtures";
import { VENMO_INSTITUTION } from "../lib/server/plaid/kind";

/**
 * The made-up December as Plaid sandbox users (Plaid's "user_custom" login with
 * override transactions), so the real sync runs against our own stories.
 * Two banks, as in life: Chase (Checking ··0193 and Sapphire ··4821) and
 * Venmo (Plaid's "Venmo - Personal", ins_132083).
 *
 * The sandbox can't make a row pending, so pending rows (Lilia's $40) are left
 * out; the pending stories (E2–E5) run on the fake bank in the sync tests.
 */

export const CHASE = "ins_56";
export const VENMO = VENMO_INSTITUTION;

/** Plaid's dollars from Tab's cents: money out is positive at Plaid. Built from text, never float math. */
export function dollarsForPlaid(cents: number): number {
  const out = -cents;
  const size = Math.abs(out);
  return Number(`${out < 0 ? "-" : ""}${Math.floor(size / 100)}.${String(size % 100).padStart(2, "0")}`);
}

const kinds = {
  checking: { type: "depository", subtype: "checking" },
  credit: { type: "credit", subtype: "credit card" },
  venmo: { type: "depository", subtype: "checking" },
} as const;

/** The day you bought it, in New York, from the fixture's purchase time if it has one. */
const purchaseDay = (r: (typeof rows)[number]) =>
  r.authorizedDate ?? (r.authorizedAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(r.authorizedAt)) : r.postedDate);

/** The sandbox rows: posted, and not after `today` (Plaid's sandbox refuses future days). */
export function sandboxRows(today: string) {
  return rows.filter((r) => !r.pending && r.postedDate <= today);
}

/** user_custom's password: the JSON config for one bank's accounts and their rows. */
export function customUser(institution: typeof CHASE | typeof VENMO, today: string): string {
  const mine = accounts.filter((a) => (institution === VENMO ? a.kind === "venmo" : a.kind !== "venmo"));
  return JSON.stringify({
    override_accounts: mine.map((a) => ({
      ...kinds[a.kind],
      starting_balance: 5000,
      meta: { name: a.name, ...(a.mask ? { mask: a.mask } : {}) },
      transactions: sandboxRows(today)
        .filter((r) => r.accountId === a.id)
        .map((r) => ({ date_transacted: purchaseDay(r), date_posted: r.postedDate, amount: dollarsForPlaid(r.amount), description: r.name, currency: "USD" })),
    })),
  });
}

export { START_DATE };
