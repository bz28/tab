import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { findTransfers, ME, type Ledger } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { applyChange, applyChanges, type SyncChange } from "@/lib/labels/apply";
import { pairingInput } from "@/lib/labels/changes";
import type { Patch, TabState } from "@/lib/labels/state";

import { december } from "./test-helpers";

/**
 * The sync's changes in bulk (`applyChanges`): the same entries, patches and
 * end state as applying each with `applyChange` in turn, with the checks over
 * the whole state run once. Real Postgres only to load the made-up December.
 */

/** A row the money math will call broken once it's a Transfer: how a test makes one change in a batch break a rule. */
const poison = vi.hoisted(() => ({ rowId: undefined as string | undefined }));
vi.mock("@tab/ledger", async (original) => {
  const real = await original<typeof import("@tab/ledger")>();
  return {
    ...real,
    check: (ledger: Ledger) => [
      ...real.check(ledger),
      ...(poison.rowId && ledger.labels[poison.rowId]?.type === "Transfer" ? [{ code: "not-cents" as const, where: `row ${poison.rowId}` }] : []),
    ],
  };
});

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const AT = "2026-12-30T16:00:00.000Z";

/** Fresh ids in order, the same every run. */
const ids = () => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${(n++).toString().padStart(12, "0")}`;
};

/** A patch without the times a settlement gets (the batch gives each change its own millisecond). */
const timeless = (p: Patch) => JSON.parse(JSON.stringify(p, (k, v) => (k === "at" ? undefined : v))) as unknown;

/** One change at a time, through `applyChange`, each a millisecond after the last time the one before used. */
function oneByOne(state: TabState, changes: SyncChange[]) {
  let current = state;
  const entries = [];
  const refused = [];
  const newId = ids();
  for (const [i, change] of changes.entries()) {
    const outcome = applyChange(current, change, { who: "sync", at: new Date(Date.parse(AT) + i * 10).toISOString(), newId });
    if (!outcome.ok) {
      refused.push({ change, error: outcome.error });
      continue;
    }
    if (outcome.entry) entries.push(outcome.entry);
    current = outcome.state;
  }
  return { state: current, entries, refused };
}

const sameEnd = (a: TabState, b: TabState) => {
  expect(a.ledger.labels).toEqual(b.ledger.labels);
  expect(a.ledger.settlements.map((s) => ({ ...s }))).toEqual(b.ledger.settlements.map((s) => ({ ...s })));
  expect(a.pairs).toEqual(b.pairs);
  expect(a.apart).toEqual(b.apart);
  expect(a.reviewed).toEqual(b.reviewed);
  expect(a.loose).toEqual(b.loose);
  expect(a.ties).toEqual(b.ties);
};

describe.skipIf(!serverUrl)("the write path in bulk", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(() => testDb?.drop());

  test("E12 many sync changes at once give exactly the entries one at a time would, each with its own time", async () => {
    const d = await december(testDb.db);
    await d.ok({ kind: "splitEven", rowId: d.row("lilia-pending"), people: [ME, d.person("sam")] });
    const state = await d.state();
    const pairs = findTransfers(pairingInput(state)).pairs;
    expect(pairs.length).toBe(3);
    const first = pairs[0]!;
    const changes: SyncChange[] = [
      ...pairs.map((m): SyncChange => ({ kind: "pairTransfer", hiddenRowId: m.hidden, countedRowId: m.counted })),
      // A later change in the batch sees what the earlier ones did: the first pair comes apart again.
      { kind: "unpair", hiddenRowId: first.hidden },
      // Labels move from the pending Lilia row to its posted one; then a refusal that changes nothing else.
      { kind: "carryOver", fromRowId: d.row("lilia-pending"), toRowId: d.row("lilia-posted") },
      { kind: "pairTransfer", hiddenRowId: first.hidden, countedRowId: first.hidden },
    ];
    const batch = applyChanges(state, changes, { who: "sync", at: AT, newId: ids() });
    const single = oneByOne(state, changes);

    expect(batch.refused).toEqual(single.refused);
    expect(batch.refused.map((r) => r.error)).toEqual(["Pick two different rows"]);
    expect(batch.entries.map((e) => [e.kind, e.what])).toEqual([
      ["pairTransfer", "Same money"],
      ["pairTransfer", "Same money"],
      ["pairTransfer", "Same money"],
      ["unpair", "Unpaired"],
      ["carryOver", "Carried over"],
    ]);
    expect(batch.entries.map((e) => ({ ...e, at: undefined, kind: undefined, index: undefined, patches: e.patches.map(timeless) }))).toEqual(
      single.entries.map((e) => ({ ...e, at: undefined, kind: undefined, patches: e.patches.map(timeless) })),
    );
    sameEnd(batch.state, single.state);
    // Each change its own moment, in order, and every settlement it made a moment of its own.
    const times = batch.entries.map((e) => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
    expect(new Set(Object.values(batch.state.settledAt)).size).toBe(Object.keys(batch.state.settledAt).length);
  });

  test("E12 a change that would break a rule is refused on its own, as it would be alone, and the rest still go through", async () => {
    const d = await december(testDb.db);
    const state = await d.state();
    const [a, b, c] = findTransfers(pairingInput(state)).pairs.map((m): SyncChange => ({ kind: "pairTransfer", hiddenRowId: m.hidden, countedRowId: m.counted }));
    const bad = b as Extract<SyncChange, { kind: "pairTransfer" }>;
    poison.rowId = bad.hiddenRowId;
    try {
      const alone = applyChange(state, bad, { who: "sync", at: AT, newId: ids() });
      expect(alone.ok).toBe(false);
      const changes = [a!, bad, c!];
      const batch = applyChanges(state, changes, { who: "sync", at: AT, newId: ids() });
      expect(batch.refused).toEqual([{ change: bad, error: alone.ok ? "" : alone.error }]);
      expect(batch.entries.map((e) => e.what)).toEqual(["Same money", "Same money"]);
      expect(batch.state.pairs[bad.hiddenRowId]).toBeUndefined();
      expect(Object.keys(batch.state.pairs)).toHaveLength(Object.keys(state.pairs).length + 2);
      sameEnd(batch.state, oneByOne(state, changes).state);
    } finally {
      poison.rowId = undefined;
    }
  });
});
