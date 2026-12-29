import { expect, test } from "vitest";

import { backHref } from "./back";

test("Back goes to a page in Tab", () => {
  expect(backHref("/people/x", "/activity")).toBe("/people/x");
  expect(backHref("/activity/r/split?back=%2Fpeople", "/activity")).toBe("/activity/r/split?back=%2Fpeople");
  expect(backHref(undefined, "/activity")).toBe("/activity");
  expect(backHref(["/a", "/b"], "/activity")).toBe("/activity");
});

test("Back never leaves Tab, however the address is dressed up", () => {
  for (const back of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "https://evil.com", "javascript:alert(1)", "evil.com", "/.//evil.com", "/..//evil.com", "/a/..//evil.com", "/%2e//evil.com", "/./\\evil.com"]) {
    expect(backHref(back, "/activity"), JSON.stringify(back)).toBe("/activity");
  }
});
