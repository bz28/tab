import { ME, type Ledger } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import { droppedWords } from "./plan-parts";
import type { TabState } from "./state";

/** E14: a dropped payback's flag and its history name the dropped purchase one way, as every screen names a purchase. */
describe("E14 what the bank dropped, in words", () => {
  const ledger: Ledger = {
    rows: [
      { id: "v", accountId: "venmo", amount: -3000, currency: "USD", name: "Venmo", party: "Sam Park", postedDate: "2026-12-10", pending: true, removed: true, bankCategoryId: null },
      { id: "z", accountId: "chk", amount: 1500, currency: "USD", name: "Zelle from Alex Chen", postedDate: "2026-12-11", pending: false, bankCategoryId: null },
    ],
    labels: { v: { type: "Spending", categoryId: null, mode: "even", shares: [{ person: ME, amount: -1500 }, { person: "alex", amount: -1500 }] } },
    people: [{ id: "alex", name: "Alex Chen" }],
    startingBalances: [],
    settlements: [{ kind: "link", paymentRowId: "z", share: { rowId: "v", person: "alex" }, amount: 1500 }],
  };
  const state = { ledger, accounts: [{ id: "venmo", name: "Venmo", mask: null, kind: "venmo" }, { id: "chk", name: "Checking", mask: "2222", kind: "checking" }] } as unknown as TabState;

  test("E14 a dropped Venmo you sent reads as 'your $30.00 Venmo to Sam Park', as the purchase reads everywhere", () => {
    expect(droppedWords(state, ledger.settlements[0] as Extract<Ledger["settlements"][number], { kind: "link" }>)).toBe("The bank dropped your $30.00 Venmo to Sam Park: relink Alex Chen's $15.00");
  });
});
