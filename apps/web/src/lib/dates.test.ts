import { expect, test } from "vitest";
import { formatDay, formatSyncTime } from "./dates";

test("sync times show in New York time, whatever zone the server runs in", () => {
  expect(formatSyncTime("2026-12-28T22:52:00-05:00")).toBe("Dec 28, 10:52 PM");
  // 03:30 UTC on Jan 1 is still Dec 31 in New York.
  expect(formatSyncTime("2027-01-01T03:30:00Z")).toBe("Dec 31, 10:30 PM");
});

test("a calendar day reads as a short date, with the year only when it's another one", () => {
  expect(formatDay("2026-12-02")).toBe("Dec 2");
  expect(formatDay("2027-01-02")).toBe("Jan 2, 2027");
});
