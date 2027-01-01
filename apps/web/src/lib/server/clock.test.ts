import { expect, test } from "vitest";

import { calendarNow } from "./clock";

const real = () => new Date("2027-03-04T15:00:00Z");
const PIN = "2027-01-01T02:00:00.000Z";

test("T7 screen tests pin the calendar: TAB_E2E=1 with TAB_E2E_NOW reads that instant, in a production build too", () => {
  expect(calendarNow({ TAB_E2E: "1", TAB_E2E_NOW: PIN }, real).toISOString()).toBe(PIN);
  expect(calendarNow({ NODE_ENV: "production", TAB_E2E: "1", TAB_E2E_NOW: PIN }, real).toISOString()).toBe(PIN);
});

test("I6 the calendar pin is never honored on Vercel or without the e2e flag", () => {
  const cases: Record<string, string>[] = [
    // On Vercel, whatever else is set: preview, production and development deployments all carry VERCEL_ENV.
    { VERCEL_ENV: "production", TAB_E2E: "1", TAB_E2E_NOW: PIN },
    { VERCEL_ENV: "preview", TAB_E2E: "1", TAB_E2E_NOW: PIN },
    { VERCEL_ENV: "development", TAB_E2E: "1", TAB_E2E_NOW: PIN },
    // A production server (or dev) with a stray TAB_E2E_NOW but no flag.
    { NODE_ENV: "production", TAB_E2E_NOW: PIN },
    { TAB_E2E_NOW: PIN },
    { TAB_E2E: "true", TAB_E2E_NOW: PIN },
    { TAB_E2E: "1" },
    {},
  ];
  for (const env of cases) expect(calendarNow(env, real).toISOString(), JSON.stringify(env)).toBe(real().toISOString());
});

test("T7 a pin that isn't an instant fails loudly instead of running on the real day", () => {
  for (const bad of ["Dec 31", "2026-12-31", "tomorrow", "2026-12-31T21:00:00"]) {
    expect(() => calendarNow({ TAB_E2E: "1", TAB_E2E_NOW: bad }, real), bad).toThrow(/TAB_E2E_NOW/);
  }
  expect(calendarNow({ TAB_E2E: "1", TAB_E2E_NOW: "2026-12-31T21:00:00-05:00" }, real).toISOString()).toBe(PIN);
});

test("I6 with nothing set it is the real clock", () => {
  const before = Date.now();
  const now = calendarNow({}).getTime();
  expect(now).toBeGreaterThanOrEqual(before);
  expect(now).toBeLessThanOrEqual(Date.now());
});
