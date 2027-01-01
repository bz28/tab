import { expect, test } from "vitest";
import * as fc from "fast-check";

import { centsInput, formatCents, parseCents } from "./money";

test("money out shows a minus sign, money in shows plus only when signed", () => {
  expect(formatCents(-8640)).toBe("−$86.40");
  expect(formatCents(15000, "USD", { signed: true })).toBe("+$150.00");
  expect(formatCents(21500)).toBe("$215.00");
  expect(formatCents(0, "USD", { signed: true })).toBe("$0.00");
});

test("cents are split with integer math, with thousands separators", () => {
  expect(formatCents(-391000)).toBe("−$3,910.00");
  expect(formatCents(6667)).toBe("$66.67");
  expect(formatCents(1)).toBe("$0.01");
  expect(formatCents(123456789)).toBe("$1,234,567.89");
  expect(formatCents(234005)).toBe("$2,340.05");
});

test("one money format: whole dollars still show their cents", async () => {
  expect(formatCents(20000)).toBe("$200.00");
  await fc.assert(fc.property(fc.integer({ min: -1e12, max: 1e12 }), (cents) => /\.\d{2}$/.test(formatCents(cents))));
});

test("another currency shows its code", () => {
  expect(formatCents(-1250, "EUR")).toBe("−EUR 12.50");
});

test("anything but whole cents is refused", () => {
  expect(() => formatCents(86.4)).toThrow(TypeError);
  expect(() => formatCents(Number.NaN)).toThrow(TypeError);
});

test("a typed amount is read as whole cents, with no floats", () => {
  expect(parseCents("12")).toBe(1200);
  expect(parseCents("12.5")).toBe(1250);
  expect(parseCents("$1,234.56")).toBe(123456);
  expect(parseCents(".07")).toBe(7);
  expect(parseCents("0.10")).toBe(10);
  // 0.1 + 0.2 in floats is 0.30000000000000004; here it never is.
  expect(parseCents("66.67")).toBe(6667);
});

test("anything that isn't an amount reads as nothing", () => {
  for (const text of ["", " ", ".", "-5", "1.234", "abc", "1e3", "12.5.0"]) expect(parseCents(text), text).toBeNull();
});

test("an amount shown in a field reads back as the same cents", async () => {
  await fc.assert(fc.property(fc.integer({ min: 0, max: 10_000_000_00 }), (cents) => parseCents(centsInput(cents)) === cents));
});
