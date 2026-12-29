import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { rowSheet } from "@/lib/labels/sheets";

import { logoUrl } from "./load";
import { december, type December } from "./test-helpers";

/** Merchant logos: Plaid's logo_url, read out of the stored row (the row itself untouched), https only. */

test("a merchant logo reaches the screens only as an https address", () => {
  expect(logoUrl("https://plaid-merchant-logos.plaid.com/uber_1060.png")).toBe("https://plaid-merchant-logos.plaid.com/uber_1060.png");
  for (const bad of [null, "", "http://example.com/a.png", "javascript:alert(1)", "data:image/png;base64,AAAA", "not a url", `https://x.com/${"a".repeat(2100)}`]) {
    expect(logoUrl(bad), String(bad).slice(0, 30)).toBeNull();
  }
});

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("logos on stored rows", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    d = await december(testDb.db);
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  test("a row's logo_url shows as its logo; a row without one, or with an http one, has none", async () => {
    const logo = "https://plaid-merchant-logos.plaid.com/uber_1060.png";
    const withLogo = await d.arrive({ amount: -2410, name: "Uber", bankCategory: null, date: "2026-12-27", raw: { transaction_id: "fake", logo_url: logo } });
    const plain = await d.arrive({ amount: -1000, name: "Corner Deli", bankCategory: null, date: "2026-12-27", raw: { transaction_id: "fake2", logo_url: "http://example.com/x.png" } });
    const state = await d.state();
    const rows = state.ledger.rows;
    // The Split, Link and share sheets' row line carries it too, so the sheet shows the same logo as the list.
    expect(rowSheet(state, withLogo)?.row.logoUrl).toBe(logo);
    expect(rowSheet(state, plain)?.row).not.toHaveProperty("logoUrl");
    expect(rows.find((r) => r.id === withLogo)?.logoUrl).toBe(logo);
    expect(rows.find((r) => r.id === plain)).not.toHaveProperty("logoUrl");
    // Only that one field: nothing else of the bank's JSON rides along.
    expect(rows.find((r) => r.id === withLogo)).not.toHaveProperty("raw");
  });
});
