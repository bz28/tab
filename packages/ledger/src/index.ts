/**
 * Tab's money math. Every amount is an integer number of cents, money out is
 * negative, and nothing here reads the clock, the network, or randomness.
 * The real functions (splits, links, totals) arrive in PR 3.
 */

/** An amount of money in integer cents. Money out is negative. */
export type Cents = number;

/** True when `value` is a safe integer, the only valid shape for cents. */
export function isCents(value: unknown): value is Cents {
  return typeof value === "number" && Number.isSafeInteger(value);
}
