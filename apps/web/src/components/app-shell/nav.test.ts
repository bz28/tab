import { expect, test } from "vitest";
import { currentOf, isCurrent, sidebarItems } from "./nav";

test("Home is current only on Home", () => {
  expect(isCurrent("/", "/")).toBe(true);
  expect(isCurrent("/", "/accounts")).toBe(false);
});

test("Accounts stays current on Categories, its page underneath", () => {
  expect(isCurrent("/accounts", "/accounts")).toBe(true);
  expect(isCurrent("/accounts", "/accounts/categories")).toBe(true);
  expect(isCurrent("/accounts", "/accountsettings")).toBe(false);
});

test("Y11 the sidebar's Categories is current on Categories, not Accounts under it; Insights on Insights", () => {
  const hrefs = sidebarItems.map((i) => i.href);
  expect(hrefs).toEqual(["/", "/review", "/activity", "/insights", "/accounts/categories", "/people", "/accounts"]);
  expect(currentOf(hrefs, "/accounts/categories")).toBe("/accounts/categories");
  expect(currentOf(hrefs, "/accounts")).toBe("/accounts");
  expect(currentOf(hrefs, "/insights")).toBe("/insights");
  expect(currentOf(hrefs, "/activity/abc/split")).toBe("/activity");
});
