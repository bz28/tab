import { testDatabaseUrl } from "@tab/db/testing";
import { describe, expect, test } from "vitest";

import { readTab } from "@/lib/server/labels/read";
import { TODAY } from "@/lib/server/labels/test-helpers";
import { periodAround } from "@/lib/tab/period";
import type { ScreenKey } from "@/lib/tab/screen";
import { databaseWithLabeledUser, wireBytes } from "@/test/big-user";

import { screenOf } from "./screens";

/**
 * V4: what a screen gets doesn't grow with your history. A made-up user at a real user's size (two years, about
 * 3,150 rows, every sixth purchase split, paybacks linked: `big-user.ts`) and the same user with one year: each
 * screen's view, in bytes as React sends it (`wireBytes`), is about the same at both, and a small part of the whole
 * state (which every screen got before, and which doubles with the history). To review also holds every share
 * someone still owes on (a money-in card offers them), so it grows with what's owed, not with the history.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

const keys = (rowId: string): ScreenKey[] => [
  { screen: "shell" },
  { screen: "home", period: periodAround("month", "2026-12-15") },
  { screen: "insights", period: periodAround("month", "2026-12-15"), category: null },
  { screen: "activity", query: "", rows: 150, beside: null },
  { screen: "row", rowId },
  { screen: "categories" },
];

async function sizes(days: number, start: string) {
  const u = await databaseWithLabeledUser(serverUrl ?? "", days, start);
  try {
    const tab = await readTab(u.db, u.userId);
    // A split purchase from December: on screen at both sizes.
    const row = tab.rows.find((r) => r.labels.shares.length > 1 && r.row.postedDate >= "2026-12-01")?.row.id ?? "";
    const screens = Object.fromEntries(keys(row).map((key) => [key.screen, wireBytes(screenOf(tab, key, TODAY))]));
    // Insights over a whole year with its biggest category opened: numbers only, however long the history.
    const year = periodAround("year", "2026-06-01");
    const biggest = screenOf(tab, { screen: "insights", period: year, category: null }, TODAY).insights?.lines[0]?.key ?? null;
    const insightsYear = wireBytes(screenOf(tab, { screen: "insights", period: year, category: biggest }, TODAY));
    return { rows: u.rows, whole: wireBytes(tab), screens, insightsYear, review: wireBytes(screenOf(tab, { screen: "review", row: null }, TODAY)) };
  } finally {
    await u.drop();
  }
}

describe.skipIf(!serverUrl)("V4 a screen's view doesn't grow with your history", () => {
  test("V4 at one year and at two, each screen gets about the same, and a small part of the whole", { timeout: 300_000 }, async () => {
    const year = await sizes(365, "2026-01-01");
    const two = await sizes(730, "2025-01-01");
    expect(two.rows).toBeGreaterThanOrEqual(3100);
    // What every screen used to get: the whole state, twice as big at twice the history.
    expect(two.whole).toBeGreaterThan(2_000_000);
    expect(two.whole / year.whole).toBeGreaterThan(1.8);
    for (const [screen, bytes] of Object.entries(two.screens)) {
      expect(bytes, screen).toBeLessThan(250_000);
      expect(bytes / (year.screens[screen] ?? 1), screen).toBeLessThan(1.25);
    }
    expect(two.review).toBeLessThan(400_000);
    expect(two.insightsYear).toBeLessThan(250_000);
    expect(two.insightsYear / year.insightsYear).toBeLessThan(1.25);
    process.stderr.write(`V4 bytes: ${JSON.stringify({ year, two })}\n`);
  });
});
