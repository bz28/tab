import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { Money } from "./money";
import { RowBadge } from "./row-badge";
import { inputClass } from "./sheet";

test("each row badge says what it is", () => {
  const text = (badge: Parameters<typeof RowBadge>[0]["badge"]) =>
    renderToStaticMarkup(<RowBadge badge={badge} />).replace(/<[^>]+>/g, "");
  expect(text({ kind: "justMe" })).toBe("just me");
  expect(text({ kind: "split", people: 3 })).toBe("split 3");
  expect(text({ kind: "notMine" })).toBe("not mine");
  expect(text({ kind: "payback" })).toBe("payback");
  expect(text({ kind: "transfer" })).toBe("transfer");
  expect(text({ kind: "pending" })).toBe("pending");
  expect(text({ kind: "left", cents: 1000 })).toBe("$10.00 left");
  expect(text({ kind: "left", cents: 8333 })).toBe("$83.33 left");
});

test("money in is green only when asked; money out never is", () => {
  expect(renderToStaticMarkup(<Money cents={15000} signed colorIn />)).toContain("text-positive");
  expect(renderToStaticMarkup(<Money cents={-8640} signed colorIn />)).not.toContain("text-positive");
  expect(renderToStaticMarkup(<Money cents={21500} />)).not.toContain("text-positive");
  expect(renderToStaticMarkup(<Money cents={-8640} />)).toContain("−$86.40");
});

test("J8 every text field is 16px on a phone (no iOS zoom), the body size from a laptop up", () => {
  expect(inputClass.split(" ")).toEqual(expect.arrayContaining(["text-base", "md:text-body"]));
  expect(inputClass.split(" ")).not.toContain("text-body");
});
