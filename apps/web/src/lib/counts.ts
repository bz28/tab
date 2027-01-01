/**
 * How many of something, the one way every screen says it: whole numbers with thousands separators
 * ("2,491"), and the noun that fits ("1 payment", "2,491 payments"). Every count goes through here, so
 * no screen ever shows "2491". (Money has its own format: `formatCents`.)
 */
const counting = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** A count as digits: "7", "2,491". */
export const formatCount = (n: number): string => counting.format(n);

/** A count with its noun: "1 payment", "2,491 payments" (`many` defaults to the noun plus "s"). */
export const countOf = (n: number, one: string, many = `${one}s`): string => `${formatCount(n)} ${n === 1 ? one : many}`;
