import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import type { ShareLine } from "@/lib/labels/sheets";

import { OddCent } from "./split-sheet";

const names = { me: "You", alex: "Alex Chen", sam: "Sam Park", jordan: "Jordan Lee" };
const shares = (amounts: Record<string, number>) => Object.entries(amounts).map(([person, amount]) => ({ person, amount }) as ShareLine);
const text = (row: number, amounts: Record<string, number>) =>
  renderToStaticMarkup(<OddCent row={row} shares={shares(amounts)} names={names} />).replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

test("B7 an even split that doesn't go evenly names who got the cent less", () => {
  expect(text(-20000, { me: -6667, alex: -6667, sam: -6666 })).toBe("$200.00 doesn't split into three evenly, so Sam's share is a cent less.");
});

test("B7 when fewer got the extra cent, it names them instead", () => {
  expect(text(-10001, { me: -2501, alex: -2500, sam: -2500, jordan: -2500 })).toBe("$100.01 doesn't split into four evenly, so your share is a cent more.");
  expect(text(-10002, { me: -2501, alex: -2501, sam: -2500, jordan: -2500 })).toBe("$100.02 doesn't split into four evenly, so Sam's and Jordan's shares are a cent less.");
});

test("B7 an even split that goes evenly says nothing, and neither do amounts more than a cent apart", () => {
  expect(text(-9000, { me: -3000, alex: -3000, sam: -3000 })).toBe("");
  expect(text(-20000, { me: -10000, alex: -6000, sam: -4000 })).toBe("");
});
