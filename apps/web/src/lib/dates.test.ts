import { expect, test } from "vitest";
import { formatDay, formatSyncTime, yearIn } from "./dates";

test("sync times show in New York time, whatever zone the server runs in", () => {
  expect(formatSyncTime("2026-12-28T22:52:00-05:00")).toBe("Dec 28, 10:52 PM");
  // 03:30 UTC on Jan 1 is still Dec 31 in New York.
  expect(formatSyncTime("2027-01-01T03:30:00Z")).toBe("Dec 31, 10:30 PM");
});

test("a calendar day reads as a short date, with the year only when it's another one", () => {
  expect(formatDay("2026-12-02", "2026")).toBe("Dec 2");
  expect(formatDay("2027-01-02", "2026")).toBe("Jan 2, 2027");
  // Next year, this year's days are the ones without a year.
  expect(formatDay("2027-01-02", "2027")).toBe("Jan 2");
  expect(formatDay("2026-12-02", "2027")).toBe("Dec 2, 2026");
});

test("this year is New York's, whatever zone the server runs in", () => {
  // 03:30 UTC on Jan 1 is still Dec 31 in New York.
  expect(yearIn(new Date("2027-01-01T03:30:00Z"))).toBe("2026");
  expect(yearIn(new Date("2027-01-01T05:30:00Z"))).toBe("2027");
});
