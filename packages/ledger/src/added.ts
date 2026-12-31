import type { Row, RowType } from "./types";

/**
 * Rows you add yourself: money your bank won't show (a cash dinner, a payment
 * another way), there so you can split it and link paybacks to it
 * ([decision](../../../docs/decisions/2026-12-31_rows_you_add.md), option A).
 */

/**
 * Whether a row's money counts in your spend, total paid and paid for others:
 * every row from your bank or Venmo, never one you added. Its money already
 * counted when it left your bank (the ATM withdrawal is your spend), so
 * counting the cash dinner too would count the same money twice (rule 5).
 * Other people's shares of a row you added still count in what they owe you
 * (`personCard`), and money in you added counts as income when it is Income.
 * The one place this is decided: a Cash wallet (option B) changes only this.
 */
export const countsInSpend = (row: Pick<Row, "added">): boolean => row.added === undefined;

/**
 * The types a row you added can have: a purchase (Spending), or money in
 * (Income, or a Payback to link to what someone owes). Never a Transfer
 * (it's on no account, so it can't be the same money as one) or a Refund
 * (refunds belong to the bank's charges); nor is one ever refunded. `check`
 * holds every row you added to it.
 */
export const ADDED_ROW_TYPES: readonly RowType[] = ["Spending", "Income", "Payback"];
