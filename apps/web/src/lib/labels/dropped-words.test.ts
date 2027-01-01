import { ME, type Ledger } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import { droppedWords } from "./plan-parts";
import { droppedLines } from "./sheets";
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

  test("E14 N14 a dropped payment that paid a debt from before Tab names it once, in the word list's words", () => {
    const before: Ledger = {
      ...ledger,
      rows: [{ id: "zm", accountId: "chk", amount: 4000, currency: "USD", name: "Zelle from Morgan Reyes", postedDate: "2026-12-20", pending: false, removed: true, bankCategoryId: null }],
      labels: {},
      people: [{ id: "morgan", name: "Morgan Reyes" }],
      startingBalances: [{ id: "b", person: "morgan", amount: 4000, date: "2026-11-01" }],
      settlements: [{ kind: "link", paymentRowId: "zm", share: { startingBalanceId: "b" }, amount: 4000 }],
    };
    expect(droppedWords({ ...state, ledger: before } as unknown as TabState, before.settlements[0] as Extract<Ledger["settlements"][number], { kind: "link" }>)).toBe(
      "The bank dropped Zelle from Morgan Reyes, so $40.00 of what Morgan Reyes owed before Tab isn't paid back now",
    );
  });

  test("E14 two paybacks through one dropped purchase read alike but are two flags, each keyed by its own payment", () => {
    const two: Ledger = {
      ...ledger,
      rows: [...ledger.rows, { id: "z2", accountId: "chk", amount: 1500, currency: "USD", name: "Zelle from Alex Chen", postedDate: "2026-12-12", pending: false, bankCategoryId: null }],
      labels: { v: { type: "Spending", categoryId: null, mode: "custom", shares: [{ person: ME, amount: 0 }, { person: "alex", amount: -3000 }] } },
      settlements: [
        { kind: "link", paymentRowId: "z", share: { rowId: "v", person: "alex" }, amount: 1500 },
        { kind: "link", paymentRowId: "z2", share: { rowId: "v", person: "alex" }, amount: 1500 },
      ],
    };
    const lines = droppedLines({ ...state, ledger: two, pairs: {}, loose: {}, cashPayments: [] } as unknown as TabState);
    expect(lines.map((l) => l.words)).toEqual(["The bank dropped your $30.00 Venmo to Sam Park: relink Alex Chen's $15.00", "The bank dropped your $30.00 Venmo to Sam Park: relink Alex Chen's $15.00"]);
    expect(new Set(lines.map((l) => l.key)).size).toBe(2);
    expect(lines.map((l) => l.handled)).toMatchObject([{ paymentRowId: "z" }, { paymentRowId: "z2" }]);
  });
});
