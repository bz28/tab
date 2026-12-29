import { expect } from "vitest";
import { effectiveLabels, type Labels, type Ledger, type Result, type Row } from "../src";

/** A small fake ledger: Alex, Sam and Jordan, and whatever rows a test needs. */
export function ledgerOf(rows: Row[]): Ledger {
  return {
    rows,
    labels: {},
    people: [
      { id: "alex", name: "Alex Chen" },
      { id: "sam", name: "Sam Park" },
      { id: "jordan", name: "Jordan Lee" },
    ],
    startingBalances: [],
    settlements: [],
  };
}

type RowFields = Pick<Row, "id" | "amount"> & Partial<Row>;

export function row(r: RowFields): Row {
  return {
    accountId: r.amount < 0 ? "sapphire" : "venmo",
    currency: "USD",
    name: r.id,
    postedDate: "2026-12-10",
    pending: false,
    bankCategoryId: "restaurants",
    ...r,
  };
}

/** The value of a Result that must have succeeded. */
export function must<T>(result: Result<T>): T {
  if (!result.ok) expect.fail(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

/** A row's effective labels, failing the test if the row is missing. */
export function labelsOf(ledger: Ledger, rowId: string): Labels {
  const r = ledger.rows.find((x) => x.id === rowId);
  if (!r) expect.fail(`no row ${rowId}`);
  return effectiveLabels(ledger, r);
}
