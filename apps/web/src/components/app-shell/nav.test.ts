import { expect, test } from "vitest";
import { isCurrent } from "./nav";

test("Home is current only on Home", () => {
  expect(isCurrent("/", "/")).toBe(true);
  expect(isCurrent("/", "/accounts")).toBe(false);
});

test("Accounts stays current on Categories, its page underneath", () => {
  expect(isCurrent("/accounts", "/accounts")).toBe(true);
  expect(isCurrent("/accounts", "/accounts/categories")).toBe(true);
  expect(isCurrent("/accounts", "/accountsettings")).toBe(false);
});
