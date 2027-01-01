// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { Against } from "./insights-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const text = async (node: React.ReactNode) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(node));
  const words = el.textContent ?? "";
  await act(async () => root.unmount());
  el.remove();
  return words;
};

const january = { kind: "month" as const, from: "2027-01-01", to: "2027-01-31" };
const dec1 = { kind: "custom" as const, from: "2026-12-01", to: "2026-12-01" };
const soFar = { period: january, previous: dec1, soFar: true };

test("Y15 a month under way says so far and the same days, nothing to compare with included", async () => {
  expect(await text(<Against line={{ now: 0, before: 12000, change: -12000 }} view={soFar} filters={{}} />)).toBe("So far, $120.00 less than the same days of December (Dec 1: $120.00).");
  expect(await text(<Against line={{ now: 0, before: 0, change: 0 }} view={soFar} filters={{}} />)).toBe("So far, nothing, and nothing in the same days of December either (Dec 1).");
  expect(await text(<Against line={{ now: 4500, before: 0, change: 4500 }} view={soFar} filters={{}} />)).toBe("So far, nothing in the same days of December to compare with (Dec 1).");
  // A month that's over compares with the whole month before.
  const december = { period: { kind: "month" as const, from: "2026-12-01", to: "2026-12-31" }, previous: { kind: "month" as const, from: "2026-11-01", to: "2026-11-30" }, soFar: false };
  expect(await text(<Against line={{ now: 0, before: 0, change: 0 }} view={december} filters={{}} />)).toBe("Nothing in November either.");
});
