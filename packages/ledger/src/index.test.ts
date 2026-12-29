import { describe, expect, test } from "vitest";
import { isCents } from "./index";

describe("isCents", () => {
  test("accepts whole cents, positive, negative and zero", () => {
    expect(isCents(8640)).toBe(true);
    expect(isCents(-20000)).toBe(true);
    expect(isCents(0)).toBe(true);
  });

  test("rejects fractions of a cent, NaN, unsafe integers and strings", () => {
    expect(isCents(86.4)).toBe(false);
    expect(isCents(Number.NaN)).toBe(false);
    expect(isCents(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(isCents("8640")).toBe(false);
  });
});
