import { describe, expect, test } from "vitest";

import { beforeTab, periodAround, periodFrom, periodHref, periodLabel, shiftPeriod, switchPeriod } from "./period";

const TODAY = "2026-12-29";
const from = (query: string) => periodFrom(new URLSearchParams(query), TODAY);

describe("Home's period", () => {
  test("no period in the address is this month; a bad one falls back to it", () => {
    const december = { kind: "month", from: "2026-12-01", to: "2026-12-31" };
    expect(from("")).toEqual(december);
    expect(from("p=month&from=2026-02-30")).toEqual(december);
    expect(from("p=week&from=2026-11-03")).toEqual({ kind: "month", from: "2026-11-01", to: "2026-11-30" });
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
    expect(switchPeriod(from(""), "quarter")).toEqual({ kind: "quarter", from: "2026-10-01", to: "2026-12-31" });
    expect(switchPeriod(from(""), "custom")).toEqual({ kind: "custom", from: "2026-12-01", to: "2026-12-31" });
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
