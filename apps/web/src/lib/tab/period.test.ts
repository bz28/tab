import { describe, expect, test } from "vitest";

import { beforeTab, datePresets, dayNearest, dayRange, presetFor, periodAround, periodFrom, periodHref, periodLabel, periodOf, periodTitle, rangeWords, shiftPeriod, switchPeriod } from "./period";
import { filtersFrom } from "./views";

const TODAY = "2026-12-29";
const from = (query: string) => periodFrom(new URLSearchParams(query), TODAY);

describe("Home's period", () => {
  test("no period in the address is this month; a bad one falls back to it", () => {
    const december = { kind: "month", from: "2026-12-01", to: "2026-12-31" };
    expect(from("")).toEqual(december);
    expect(from("p=month&from=2026-02-30")).toEqual(december);
    expect(from("p=fortnight&from=2026-11-03")).toEqual({ kind: "month", from: "2026-11-01", to: "2026-11-30" });
    expect(from("p=custom&from=2026-12-01")).toEqual(december);
  });

  test("a month, quarter or year holds the day it's given", () => {
    expect(periodAround("month", "2028-02-10")).toEqual({ kind: "month", from: "2028-02-01", to: "2028-02-29" });
    expect(periodAround("quarter", "2026-11-15")).toEqual({ kind: "quarter", from: "2026-10-01", to: "2026-12-31" });
    expect(periodAround("year", "2026-06-01")).toEqual({ kind: "year", from: "2026-01-01", to: "2026-12-31" });
    // A custom range given backwards is read forwards.
    expect(from("p=custom&from=2026-12-20&to=2026-12-10")).toEqual({ kind: "custom", from: "2026-12-10", to: "2026-12-20" });
  });

  test("the arrows move a whole period, across years; custom moves by its own length", () => {
    expect(shiftPeriod(from(""), 1)).toEqual({ kind: "month", from: "2027-01-01", to: "2027-01-31" });
    expect(shiftPeriod(from("p=quarter&from=2026-01-01"), -1)).toEqual({ kind: "quarter", from: "2025-10-01", to: "2025-12-31" });
    expect(shiftPeriod(from("p=year&from=2026-01-01"), 1)).toEqual({ kind: "year", from: "2027-01-01", to: "2027-12-31" });
    expect(shiftPeriod(from("p=custom&from=2026-12-28&to=2027-01-03"), 1)).toEqual({ kind: "custom", from: "2027-01-04", to: "2027-01-10" });
    expect(shiftPeriod(from("p=custom&from=2026-03-01&to=2026-03-10"), -1)).toEqual({ kind: "custom", from: "2026-02-19", to: "2026-02-28" });
  });

  test("switching kind keeps the days in view", () => {
    expect(switchPeriod(from(""), "quarter", TODAY)).toEqual({ kind: "quarter", from: "2026-10-01", to: "2026-12-31" });
    expect(switchPeriod(from(""), "custom", TODAY)).toEqual({ kind: "custom", from: "2026-12-01", to: "2026-12-31" });
  });

  test("its address round-trips, and this month is plain /", () => {
    expect(periodHref(from(""), TODAY)).toBe("/");
    for (const q of ["p=month&from=2026-11-01", "p=quarter&from=2026-10-01", "p=year&from=2025-01-01", "p=custom&from=2026-11-15&to=2026-12-10"]) {
      const period = from(q);
      expect(from(periodHref(period, TODAY).slice(2))).toEqual(period);
    }
  });

  test("a year below 1000 or 100 stays that year, four digits, and has a name (it never crashes Home)", () => {
    expect(from("p=month&from=0100-01-01")).toEqual({ kind: "month", from: "0100-01-01", to: "0100-01-31" });
    expect(from("p=quarter&from=0050-03-01")).toEqual({ kind: "quarter", from: "0050-01-01", to: "0050-03-31" });
    expect(shiftPeriod(from("p=custom&from=0050-01-01&to=0050-01-10"), 1)).toEqual({ kind: "custom", from: "0050-01-11", to: "0050-01-20" });
    expect(periodLabel(from("p=month&from=0100-01-01"))).toBe("January 100");
    expect(periodLabel(from("p=quarter&from=0050-03-01"))).toBe("Jan – Mar 50");
  });

  test("its name", () => {
    expect(periodLabel(from(""))).toBe("December 2026");
    expect(periodLabel(from("p=quarter&from=2026-10-01"))).toBe("Oct – Dec 2026");
    expect(periodLabel(from("p=year&from=2026-10-01"))).toBe("2026");
    expect(periodLabel(from("p=custom&from=2026-11-15&to=2026-12-10"))).toBe("Nov 15 – Dec 10, 2026");
    expect(periodLabel(from("p=custom&from=2026-12-20&to=2027-01-05"))).toBe("Dec 20, 2026 – Jan 5, 2027");
    expect(periodLabel(from("p=custom&from=2026-12-20&to=2026-12-20"))).toBe("Dec 20, 2026");
  });

  test("G10 before Tab: all of a period, some of it, or none", () => {
    expect(beforeTab(from("p=month&from=2026-11-01"), "2026-12-01")).toBe("all");
    expect(beforeTab(from("p=quarter&from=2026-10-01"), "2026-12-01")).toBe("some");
    expect(beforeTab(from(""), "2026-12-01")).toBe("none");
  });
});

describe("T2 date presets and Home's Week", () => {
  test("T2 This week on Thu, Dec 31, 2026 is Sunday Dec 27 to Saturday Jan 2; the rest are the periods around today", () => {
    expect(datePresets("2026-12-31").map((p) => [p.label, p.period.from, p.period.to])).toEqual([
      ["This week", "2026-12-27", "2027-01-02"],
      ["Last week", "2026-12-20", "2026-12-26"],
      ["Last 30 days", "2026-12-02", "2026-12-31"],
      ["This month", "2026-12-01", "2026-12-31"],
      ["Last month", "2026-11-01", "2026-11-30"],
      ["This year", "2026-01-01", "2026-12-31"],
      ["Last year", "2025-01-01", "2025-12-31"],
    ]);
    // Across a new year, and a leap February.
    expect(datePresets("2027-01-02").find((p) => p.label === "Last month")?.period).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(datePresets("2028-03-15").find((p) => p.label === "Last month")?.period).toMatchObject({ from: "2028-02-01", to: "2028-02-29" });
    // A Sunday starts its own week; a Saturday ends it.
    expect(periodAround("week", "2026-12-27")).toEqual({ kind: "week", from: "2026-12-27", to: "2027-01-02" });
    expect(periodAround("week", "2027-01-02")).toEqual({ kind: "week", from: "2026-12-27", to: "2027-01-02" });
  });

  test("T2 a week in the address, its arrows, its name, and the days it is", () => {
    const week = from("p=week&from=2026-12-30");
    expect(week).toEqual({ kind: "week", from: "2026-12-27", to: "2027-01-02" });
    expect(shiftPeriod(week, 1)).toEqual({ kind: "week", from: "2027-01-03", to: "2027-01-09" });
    expect(shiftPeriod(week, -1)).toEqual({ kind: "week", from: "2026-12-20", to: "2026-12-26" });
    expect(periodLabel(week)).toBe("Dec 27, 2026 – Jan 2, 2027");
    expect(periodLabel(shiftPeriod(week, -1))).toBe("Dec 20 – Dec 26, 2026");
    expect(periodHref(week, TODAY)).toBe("/?p=week&from=2026-12-27");
    expect(periodOf("2026-12-20", "2026-12-26")).toEqual({ kind: "week", from: "2026-12-20", to: "2026-12-26" });
  });

  test("T2 a range in words: its preset's name, else its days", () => {
    expect(rangeWords("2026-12-27", "2027-01-02", "2026-12-31")).toBe("This week");
    expect(rangeWords("2026-11-01", "2026-11-30", "2026-12-31")).toBe("Last month");
    expect(rangeWords("2026-11-03", "2026-11-28", "2026-12-31")).toBe("Nov 3 – Nov 28");
    expect(rangeWords("2025-11-03", "2025-11-28", "2026-12-31")).toBe("Nov 3 – Nov 28, 2025");
    expect(rangeWords("2025-11-03", null, "2026-12-31")).toBe("From Nov 3, 2025");
    expect(rangeWords(null, "2026-11-28", "2026-12-31")).toBe("Up to Nov 28");
    expect(rangeWords(null, null, "2026-12-31")).toBe("Any time");
  });
});

describe("T7 switching kind lands around today", () => {
  const december = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;
  test("T7 on Thu, Dec 31, 2026, Week from this month is this week (Sun Dec 27 – Sat Jan 2), never the month's first week", () => {
    expect(switchPeriod(december, "week", "2026-12-31")).toEqual({ kind: "week", from: "2026-12-27", to: "2027-01-02" });
    expect(switchPeriod({ kind: "quarter", from: "2026-10-01", to: "2026-12-31" }, "month", "2026-12-31")).toEqual(december);
    expect(switchPeriod({ kind: "year", from: "2026-01-01", to: "2026-12-31" }, "month", "2026-12-31")).toEqual(december);
    // Across the new year: on Jan 1, this week's Month is January.
    expect(switchPeriod({ kind: "week", from: "2026-12-27", to: "2027-01-02" }, "month", "2027-01-01")).toMatchObject({ from: "2027-01-01", to: "2027-01-31" });
    expect(switchPeriod({ kind: "week", from: "2026-12-27", to: "2027-01-02" }, "month", "2026-12-31")).toEqual(december);
  });

  test("T7 a period gone by lands on its last part, one to come on its first; Custom keeps its days", () => {
    expect(switchPeriod({ kind: "month", from: "2026-11-01", to: "2026-11-30" }, "week", "2026-12-31")).toEqual({ kind: "week", from: "2026-11-29", to: "2026-12-05" });
    expect(switchPeriod({ kind: "month", from: "2027-02-01", to: "2027-02-28" }, "week", "2026-12-31")).toEqual({ kind: "week", from: "2027-01-31", to: "2027-02-06" });
    expect(switchPeriod(december, "custom", "2026-12-31")).toEqual({ kind: "custom", from: "2026-12-01", to: "2026-12-31" });
    expect(dayNearest(december, "2026-12-15")).toBe("2026-12-15");
    expect(dayNearest(december, "2027-01-01")).toBe("2026-12-31");
    expect(dayNearest(december, "2026-11-30")).toBe("2026-12-01");
  });
});

describe("R14 Activity and Home read dates from the address the same way", () => {
  const activity = (query: string) => {
    const f = filtersFrom(new URLSearchParams(query));
    return [f.from, f.to];
  };

  test("R14 a backwards range: Activity lists Dec 5 – Dec 20, as Home shows it, not nothing", () => {
    expect(activity("from=2026-12-20&to=2026-12-05")).toEqual(["2026-12-05", "2026-12-20"]);
    expect(from("p=custom&from=2026-12-20&to=2026-12-05")).toEqual({ kind: "custom", from: "2026-12-05", to: "2026-12-20" });
  });

  test("R14 a day that doesn't exist (Feb 31) is no day on Activity, as on Home; the other end still holds", () => {
    expect(activity("from=2026-02-31")).toEqual([null, null]);
    expect(activity("from=2026-02-31&to=2026-12-05")).toEqual([null, "2026-12-05"]);
    expect(from("p=custom&from=2026-02-31&to=2026-12-05")).toEqual({ kind: "month", from: "2026-12-01", to: "2026-12-31" });
  });

  test("R14 one end only, in order, or the same day: kept as given", () => {
    expect(dayRange("2026-12-05", null)).toEqual({ from: "2026-12-05", to: null });
    expect(dayRange(null, "2026-12-05")).toEqual({ from: null, to: "2026-12-05" });
    expect(dayRange("2026-12-05", "2026-12-05")).toEqual({ from: "2026-12-05", to: "2026-12-05" });
    expect(dayRange("2024-02-29", "2026-12-31")).toEqual({ from: "2024-02-29", to: "2026-12-31" });
  });
});

test("T17 Last 30 days and Last year: today is the last of 30 days; a calendar period wins when the days are the same", () => {
  // Last 30 days counts today as its last day, across a month and a year; the chip names it.
  expect(datePresets("2027-01-10").find((p) => p.label === "Last 30 days")?.period).toMatchObject({ from: "2026-12-12", to: "2027-01-10" });
  expect(datePresets("2028-03-01").find((p) => p.label === "Last 30 days")?.period).toMatchObject({ from: "2028-02-01", to: "2028-03-01" });
  expect(rangeWords("2026-12-02", "2026-12-31", "2026-12-31")).toBe("Last 30 days");
  expect(rangeWords("2025-01-01", "2025-12-31", "2026-12-31")).toBe("Last year");
  // On Nov 30, Last 30 days is all of November: it's named This month, as Home names it, and only that chip is on.
  expect(rangeWords("2026-11-01", "2026-11-30", "2026-11-30")).toBe("This month");
  expect(presetFor("2026-11-01", "2026-11-30", "2026-11-30")?.label).toBe("This month");
  expect(presetFor("2026-11-02", "2026-12-01", "2026-12-01")?.label).toBe("Last 30 days");
});

describe("H9 Home names a period as Activity's chips do, with its dates under it", () => {
  const today = "2026-12-31";
  test("this and last week, month and year: the chip's name; the dates on their own line", () => {
    expect(periodTitle(periodAround("month", today), today)).toEqual({ name: "This month", dates: "December 2026" });
    expect(periodTitle(periodAround("month", "2026-11-10"), today)).toEqual({ name: "Last month", dates: "November 2026" });
    expect(periodTitle(periodAround("week", today), today)).toEqual({ name: "This week", dates: "Dec 27, 2026 – Jan 2, 2027" });
    expect(periodTitle(periodAround("week", "2026-12-22"), today)).toEqual({ name: "Last week", dates: "Dec 20 – Dec 26, 2026" });
    expect(periodTitle(periodAround("year", today), today)).toEqual({ name: "This year", dates: "2026" });
    expect(periodTitle(periodAround("year", "2025-05-01"), today)).toEqual({ name: "Last year", dates: "2025" });
  });
  test("a period no chip names is its dates alone", () => {
    expect(periodTitle(periodAround("month", "2026-10-10"), today)).toEqual({ name: null, dates: "October 2026" });
    expect(periodTitle(periodAround("quarter", today), today)).toEqual({ name: null, dates: "Oct – Dec 2026" });
  });
});
