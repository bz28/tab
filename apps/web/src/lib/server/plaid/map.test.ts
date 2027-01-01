import { describe, expect, test } from "vitest";
import * as fc from "fast-check";

import { plaidTxn } from "@/test/fake-plaid";
import { accountFromPlaid, plaidAmountToCents, rowFromPlaid } from "./map";

describe("E10 Plaid's signs", () => {
  test("E10 money out (positive at Plaid) is negative in Tab, in whole cents", () => {
    expect(plaidAmountToCents(48)).toBe(-4800);
    expect(plaidAmountToCents(86.4)).toBe(-8640);
    expect(plaidAmountToCents(1.75)).toBe(-175);
    expect(plaidAmountToCents(0.07)).toBe(-7);
    expect(plaidAmountToCents(-70)).toBe(7000);
    expect(plaidAmountToCents(-0.1)).toBe(10);
    expect(Object.is(plaidAmountToCents(0), 0)).toBe(true);
    expect(Object.is(plaidAmountToCents(-0), 0)).toBe(true);
  });

  test("E10 any amount in cents comes back as exactly its cents, sign flipped", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -10_000_000_00, max: 10_000_000_00 }), (cents) => {
        const size = Math.abs(cents);
        const dollars = Number(`${cents < 0 ? "-" : ""}${Math.floor(size / 100)}.${String(size % 100).padStart(2, "0")}`);
        expect(plaidAmountToCents(dollars)).toBe(cents === 0 ? 0 : -cents);
      }),
    );
  });

  test("E10 an amount that isn't whole cents is refused, never rounded", () => {
    expect(() => plaidAmountToCents(1.234)).toThrow(/whole number of cents/);
    expect(() => plaidAmountToCents(1e21)).toThrow();
    expect(() => plaidAmountToCents(Number.NaN)).toThrow();
  });

  test("E10 a row keeps Plaid's JSON untouched and dates by purchase day", () => {
    const t = plaidTxn({ id: "t-1", account: "acct-1", amount: 48, name: "Lilia", date: "2026-12-20", authorizedDate: "2026-12-18" });
    const row = rowFromPlaid(t);
    expect(row).toMatchObject({ amountCents: -4800, currency: "USD", postedDate: "2026-12-20", authorizedDate: "2026-12-18", raw: t });
    expect(rowFromPlaid({ ...t, iso_currency_code: null })).toMatchObject({ amountCents: null, needsAttention: "no currency", currency: "XXX" });
    expect(rowFromPlaid({ ...t, amount: 37.474327 })).toMatchObject({ amountCents: null, needsAttention: "amount isn't whole cents", raw: { amount: 37.474327 } });
    expect(rowFromPlaid(t).needsAttention).toBeNull();
  });

  test("X11 a row's name is Plaid's merchant name when it sends one (cased as the merchant writes it), else the bank's own text as sent", () => {
    const t = plaidTxn({ id: "t-2", account: "acct-1", amount: 30, name: "AMC 0123 NEW YORK NY", date: "2026-12-05" });
    expect(rowFromPlaid({ ...t, merchant_name: "AMC Theatres" }).merchant).toBe("AMC Theatres");
    expect(rowFromPlaid({ ...t, merchant_name: null }).merchant).toBe("AMC 0123 NEW YORK NY");
    expect(rowFromPlaid({ ...t, merchant_name: null, name: "CVS" }).merchant).toBe("CVS");
  });

  test("I3 an account keeps only its last four digits", () => {
    const base = { account_id: "a", name: "Checking", official_name: null, type: "depository", subtype: "checking", balances: { iso_currency_code: "USD" } };
    expect(accountFromPlaid({ ...base, mask: "0193" } as never).mask).toBe("0193");
    expect(accountFromPlaid({ ...base, mask: "1234567890" } as never).mask).toBeNull();
  });
});
