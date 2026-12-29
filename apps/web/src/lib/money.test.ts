import { expect, test } from "vitest";
import { formatCents } from "./money";

test("money out shows a minus sign, money in shows plus only when signed", () => {
  expect(formatCents(-8640)).toBe("−$86.40");
  expect(formatCents(15000, "USD", { signed: true })).toBe("+$150.00");
  expect(formatCents(21500)).toBe("$215.00");
  expect(formatCents(0, "USD", { signed: true })).toBe("$0.00");
});

test("cents are split with integer math, with thousands separators", () => {
  expect(formatCents(-391000, "USD", { wholeDollars: true })).toBe("−$3,910");
  expect(formatCents(6667)).toBe("$66.67");
  expect(formatCents(1)).toBe("$0.01");
  expect(formatCents(123456789)).toBe("$1,234,567.89");
  expect(formatCents(234005, "USD", { wholeDollars: true })).toBe("$2,340.05");
});

test("another currency shows its code", () => {
  expect(formatCents(-1250, "EUR")).toBe("−EUR 12.50");
});

test("anything but whole cents is refused", () => {
  expect(() => formatCents(86.4)).toThrow(TypeError);
  expect(() => formatCents(Number.NaN)).toThrow(TypeError);
});
