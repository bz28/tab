import { withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import type { UserTx } from "@tab/db";

import { pendingToPick, pickPending } from "@/lib/server/plaid/questions";

import { december, type December } from "./test-helpers";

/**
 * E4 on the made-up December, as the screens read it: the bank dropped two
 * pending bar tabs, both split with Sam, and posted one $36 row without saying
 * which it replaced. `readTab` asks (`pendingPicks`), To review holds the row
 * until you answer, and your pick moves that tab's labels over as you.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("E4 which pending row became the posted one", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    d = await december(testDb.db);
    await d.splitBarTabsThenDrop();
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const pick = (pendingRowId: string, postedRowId = d.row("bar-tab-posted")) =>
    withUser(testDb.db, d.userId, (tx) => pickPending(tx, d.userId, { postedRowId, pendingRowId }));

  test("E4 two dropped pending rows could be it: readTab asks, and the row waits in To review", async () => {
    const view = await d.view();
    const posted = d.row("bar-tab-posted");
    expect(view.pendingPicks).toEqual({ [posted]: expect.arrayContaining([d.row("bar-tab-a"), d.row("bar-tab-b")]) });
    expect(view.pendingPicks[posted]).toHaveLength(2);
    const row = view.rows.find((r) => r.row.id === posted);
    expect(row).toMatchObject({ toReview: true, asIs: true, pendingPick: view.pendingPicks[posted] });
    expect(view.toReview).toContain(posted);
    // Nothing guessed: the posted row has no shares yet, and the dropped tabs count nowhere.
    expect(view.state.ledger.labels[posted]).toBeUndefined();
  });

  /** The tx, recording what each select asked for (undefined: every column, the raw JSON included). */
  const watched = (tx: UserTx, selects: (string[] | undefined)[]) =>
    new Proxy(tx, {
      get(target, key, receiver) {
        if (key !== "select") return Reflect.get(target, key, receiver);
        return (columns?: Record<string, unknown>) => {
          selects.push(columns ? Object.keys(columns) : undefined);
          return target.select(columns as never);
        };
      },
    });

  test("E4 the question costs readTab one small query when nothing is waiting, and never reads the raw JSON", async () => {
    const plain = await december(testDb.db);
    const selects: (string[] | undefined)[] = [];
    expect(await withUser(testDb.db, plain.userId, (tx) => pendingToPick(watched(tx, selects)))).toEqual([]);
    expect(selects).toHaveLength(1);
    expect(selects[0]).not.toContain("raw");

    const asked: (string[] | undefined)[] = [];
    expect(await withUser(testDb.db, d.userId, (tx) => pendingToPick(watched(tx, asked)))).toHaveLength(1);
    expect(asked).toHaveLength(2);
    for (const columns of asked) expect(columns, "a select of named columns, raw left out").toEqual(expect.not.arrayContaining(["raw"]));
    for (const columns of asked) expect(columns).toBeDefined();
  });

  test("E4 a row the question doesn't offer is refused, and nothing moves", async () => {
    const before = await d.state();
    expect(await pick(d.row("lilia-pending"))).toEqual({ ok: false, error: "That isn't one of the rows to pick from" });
    expect(await pick(d.row("bar-tab-a"), d.row("whole-foods"))).toEqual({ ok: false, error: "That isn't one of the rows to pick from" });
    expect(await d.state()).toEqual(before);
  });

  test("E4 you pick: that tab's even split moves over, re-split to the cent, as you, and the question is answered", async () => {
    const result = await pick(d.row("bar-tab-b"));
    expect(result).toMatchObject({ ok: true, entry: { who: "user", what: "Carried over" } });
    const view = await d.view();
    const posted = d.row("bar-tab-posted");
    expect(view.state.ledger.labels[posted]?.shares).toEqual([
      { person: ME, amount: -1800 },
      { person: d.person("sam"), amount: -1800 },
    ]);
    expect(view.pendingPicks).toEqual({});
    expect(view.rows.find((r) => r.row.id === posted)?.pendingPick).toBeNull();

    // Undo puts the question back exactly.
    if (!result.ok || !result.entry) throw new Error("no entry");
    expect(await d.undo(result.entry.id)).toMatchObject({ ok: true });
    expect(Object.keys((await d.view()).pendingPicks)).toEqual([posted]);
  });
});
