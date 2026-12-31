import { expect, test } from "vitest";
import { formatDay, formatMonth, formatRange, formatTime, todayIn, yearIn } from "./dates";

test("S1 times show in New York time, whatever zone the server runs in, with the year when it isn't this one", () => {
  expect(formatTime("2026-12-28T22:52:00-05:00", "2026")).toBe("Dec 28, 10:52 PM");
  // 03:30 UTC on Jan 1 is still Dec 31 in New York.
  expect(formatTime("2027-01-01T03:30:00Z", "2026")).toBe("Dec 31, 10:30 PM");
  expect(formatTime("2026-12-28T09:05:00-05:00", "2027")).toBe("Dec 28, 2026, 9:05 AM");
});

test("S1 a calendar day reads as a short date, with the year only when it's another one", () => {
  expect(formatDay("2026-12-02", "2026")).toBe("Dec 2");
  expect(formatDay("2027-01-02", "2026")).toBe("Jan 2, 2027");
  // Next year, this year's days are the ones without a year.
  expect(formatDay("2027-01-02", "2027")).toBe("Jan 2");
  expect(formatDay("2026-12-02", "2027")).toBe("Dec 2, 2026");
  // With its weekday, worked out from the day itself.
  expect(formatDay("2027-01-02", "2026", { weekday: true })).toBe("Sat, Jan 2, 2027");
  expect(formatDay("2025-01-14", "2026", { weekday: true })).toBe("Tue, Jan 14, 2025");
  expect(formatDay("2026-12-28", "2026", { weekday: true })).toBe("Mon, Dec 28");
  // null: always the year.
  expect(formatDay("2026-12-28", null)).toBe("Dec 28, 2026");
});

test("S1 a range names both years when they differ, and its one year when it isn't this one", () => {
  expect(formatRange("2025-01-06", "2026-12-30", "2026")).toBe("Jan 6, 2025 – Dec 30, 2026");
  expect(formatRange("2026-11-20", "2027-01-02", "2026")).toBe("Nov 20, 2026 – Jan 2, 2027");
  expect(formatRange("2025-01-06", "2025-12-30", "2026")).toBe("Jan 6 – Dec 30, 2025");
  expect(formatRange("2026-12-01", "2026-12-30", "2026")).toBe("Dec 1 – Dec 30");
  expect(formatRange("2026-12-01", "2026-12-30", null)).toBe("Dec 1 – Dec 30, 2026");
  expect(formatRange("2026-12-04", "2026-12-04", "2026")).toBe("Dec 4");
  expect(formatMonth("2025-03")).toBe("March 2025");
  expect(formatMonth("2026-12-15")).toBe("December 2026");
});

test("today and this year are New York's, whatever zone the server runs in", () => {
  // 03:30 UTC on Jan 1 is still Dec 31 in New York.
  expect(todayIn(new Date("2027-01-01T03:30:00Z"))).toBe("2026-12-31");
  expect(yearIn(new Date("2027-01-01T03:30:00Z"))).toBe("2026");
  expect(yearIn(new Date("2027-01-01T05:30:00Z"))).toBe("2027");
});
