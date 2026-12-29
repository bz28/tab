import type { Cents } from "./types";

/** True when `value` is a safe integer, the only valid shape for cents. */
export function isCents(value: unknown): value is Cents {
  return typeof value === "number" && Number.isSafeInteger(value);
}

/** `size` with `sign`, never -0 (which would print and compare oddly). */
const signed = (sign: number, size: number): Cents => (size === 0 ? 0 : sign * size);

/**
 * `total` split into `n` parts as even as cents allow. Leftover cents go to
 * the first parts, one each: $100 / 3 = 33.34, 33.33, 33.33.
 * Works the same for negative totals (each part keeps the total's sign).
 */
export function evenParts(total: Cents, n: number): Cents[] {
  if (n <= 0) return [];
  const sign = total < 0 ? -1 : 1;
  const size = Math.abs(total);
  const base = Math.floor(size / n);
  const extra = size - base * n;
  return Array.from({ length: n }, (_, i) => signed(sign, base + (i < extra ? 1 : 0)));
}

/**
 * `total` split in proportion to `weights`, to the cent, adding up exactly.
 * Each part gets its floor; the leftover cents go to the largest remainders
 * (ties to the earlier part). Weights are compared by size, so negative
 * shares weigh like positive ones. All-zero weights fall back to even parts.
 * BigInt keeps `total * weight` exact however large the amounts.
 */
export function proportionalParts(total: Cents, weights: Cents[]): Cents[] {
  const sizes = weights.map((w) => BigInt(Math.abs(w)));
  const weightSum = sizes.reduce((a, b) => a + b, 0n);
  if (weightSum === 0n) return evenParts(total, weights.length);
  const sign = total < 0 ? -1 : 1;
  const size = BigInt(Math.abs(total));
  const floors = sizes.map((w) => (size * w) / weightSum);
  const order = sizes
    .map((w, i) => ({ i, rem: (size * w) % weightSum }))
    .sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1));
  let left = size - floors.reduce((a, b) => a + b, 0n);
  for (const { i } of order) {
    if (left === 0n) break;
    floors[i] = (floors[i] ?? 0n) + 1n;
    left -= 1n;
  }
  // Each part is at most `total`, so it converts back to a safe integer exactly.
  // eslint-disable-next-line no-restricted-syntax -- BigInt to number, not a string parse
  return floors.map((f) => signed(sign, Number(f)));
}

export const sum = (amounts: readonly Cents[]): Cents => amounts.reduce((a, b) => a + b, 0);
