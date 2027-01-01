import { appendFileSync } from "node:fs";

import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, effectiveLabels, indexLedger, ME, NEW_YORK, rowTotals, totals, type RowType } from "@tab/ledger";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { invalid } from "@/lib/labels/apply";
import type { Change } from "@/lib/labels/changes";
import { december, type December } from "@/lib/server/labels/test-helpers";

/**
 * Audit: random sequences of pair / unpair / pickTie / setType / split / undo / pairing runs through the real write
 * path against Postgres, on the made-up December. After each step: the ledger's check(), the state's rules, and the
 * same money counted once (a pair's two rows never add more to total paid than the money that moved).
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const note = (v: unknown) => appendFileSync("/tmp/tabaudit-pairing/fuzz.txt", `${JSON.stringify(v)}\n`);

const PAIRISH = ["venmo-sam-sushi", "chase-venmo-sushi", "venmo-jordan-32", "venmo-alex-32", "chase-venmo-32", "card-payment-out", "card-payment-in", "venmo-transfer-out", "chase-venmo-transfer-in", "venmo-to-jordan", "venmo-alex-tickets"];
const TYPES: RowType[] = ["Spending", "Income", "Transfer", "Payback"];

type Op =
  | { op: "pairRun" }
  | { op: "unpair"; i: number }
  | { op: "pickTie"; i: number; j: number }
  | { op: "setType"; r: number; t: number; unpair: boolean }
  | { op: "split"; r: number }
  | { op: "handPair"; a: number; b: number }
  | { op: "undo"; back: number };

const arbOp: fc.Arbitrary<Op> = fc.oneof(
  fc.constant({ op: "pairRun" as const }),
  fc.record({ op: fc.constant("unpair" as const), i: fc.nat(5) }),
  fc.record({ op: fc.constant("pickTie" as const), i: fc.nat(5), j: fc.nat(3) }),
  fc.record({ op: fc.constant("setType" as const), r: fc.nat(PAIRISH.length - 1), t: fc.nat(TYPES.length - 1), unpair: fc.boolean() }),
  fc.record({ op: fc.constant("split" as const), r: fc.nat(PAIRISH.length - 1) }),
  fc.record({ op: fc.constant("handPair" as const), a: fc.nat(PAIRISH.length - 1), b: fc.nat(PAIRISH.length - 1) }),
  fc.record({ op: fc.constant("undo" as const), back: fc.nat(4) }),
);

describe.skipIf(!serverUrl)("audit: pairing fuzz through the write path", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const verify = async (d: December, trail: unknown[]) => {
    const tab = await d.view();
    const { state } = tab;
    const problems = check(state.ledger);
    const bad = invalid(state);
    const at = indexLedger(state.ledger);
    const double: unknown[] = [];
    for (const [h, c] of Object.entries(state.pairs)) {
      const hidden = at.row(h);
      const counted = at.row(c);
      if (!hidden || !counted) continue;
      const paid = rowTotals(state.ledger, hidden, at).totalPaid + rowTotals(state.ledger, counted, at).totalPaid;
      const inc = rowTotals(state.ledger, hidden, at).income + rowTotals(state.ledger, counted, at).income;
      if (paid > Math.abs(counted.amount) || inc > Math.abs(counted.amount) || rowTotals(state.ledger, hidden, at).totalPaid !== 0) double.push({ h, c, paid, inc });
    }
    // A pair's hidden row never asks to be linked ("$X left") either.
    const leftOnHidden = tab.moneyLeft.filter((m) => m.rowId in state.pairs || Object.values(state.pairs).includes(m.rowId));
    const totalsAgree = totals(state.ledger, { tz: NEW_YORK }).totalPaid === tab.rows.reduce((s, r) => s + rowTotals(state.ledger, r.row, at).totalPaid, 0);
    if (problems.length || bad.length || double.length || leftOnHidden.length || !totalsAgree) {
      note({ problems, bad, double, leftOnHidden, totalsAgree, trail });
    }
    expect(problems).toEqual([]);
    expect(bad).toEqual([]);
    expect(double).toEqual([]);
    expect(leftOnHidden).toEqual([]);
  };

  test("random sequences keep every pair counted once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbOp, { minLength: 3, maxLength: 20 }), async (ops) => {
        const d = await december(testDb.db);
        const entries: string[] = [];
        const trail: unknown[] = [];
        const sam = d.person("sam");
        for (const o of ops) {
          const state = await d.state();
          let c: Change | null = null;
          switch (o.op) {
            case "pairRun": {
              const run = await d.pair();
              entries.push(...run.paired.map((e) => e.id), ...run.unpaired.map((e) => e.id));
              trail.push({ o, paired: run.paired.length });
              break;
            }
            case "unpair": {
              const hidden = Object.keys(state.pairs)[o.i % Math.max(1, Object.keys(state.pairs).length)];
              if (hidden) c = { kind: "unpair", hiddenRowId: hidden };
              break;
            }
            case "pickTie": {
              const rows = Object.keys(state.ties);
              const row = rows[o.i % Math.max(1, rows.length)];
              if (row) {
                const cands = state.ties[row] ?? [];
                c = { kind: "pickTie", rowId: row, pick: o.j === 3 ? null : (cands[o.j % cands.length] ?? null) };
              }
              break;
            }
            case "setType":
              c = { kind: "setType", rowId: d.row(PAIRISH[o.r]!), type: TYPES[o.t]!, unpair: o.unpair };
              break;
            case "split":
              c = { kind: "splitEven", rowId: d.row(PAIRISH[o.r]!), people: [ME, sam] };
              break;
            case "handPair":
              c = { kind: "pairTransfer", hiddenRowId: d.row(PAIRISH[o.a]!), countedRowId: d.row(PAIRISH[o.b]!) };
              break;
            case "undo": {
              const id = entries[entries.length - 1 - (o.back % Math.max(1, entries.length))];
              if (id) {
                const r = await d.undo(id);
                trail.push({ o, ok: r.ok, err: r.ok ? undefined : r.error });
                if (r.ok && r.entry) entries.push(r.entry.id);
              }
              break;
            }
          }
          if (c) {
            const r = await d.change(c);
            trail.push({ c: { ...c, rowNames: state.ledger.rows.filter((x) => JSON.stringify(c).includes(x.id)).map((x) => x.name) }, ok: r.ok, err: r.ok ? undefined : r.error });
            if (r.ok && r.entry) entries.push(r.entry.id);
          }
          await verify(d, trail);
        }
      }),
      { numRuns: 300 },
    );
  }, 600_000);

  test("sanity: effectiveLabels import", () => expect(typeof effectiveLabels).toBe("function"));
});
