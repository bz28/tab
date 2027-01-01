import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME, leftOnPayment, openOn, owedToYou } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { december, type December } from "./test-helpers";

/**
 * Undoing a link through the write path, against a real Postgres: a share a payback made is recorded on the share
 * (stored, read back), and "They weren't in this" unlinks and takes it off in one change, with one Undo.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("Z. Undoing a link", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  /** Pietro's Pizzeria −$60.00 on the card, and Sam's Venmo +$20.00 that says it paid for it. */
  async function samPaidForPietros() {
    d = await december(testDb.db);
    const pietros = await d.arrive({ amount: -6000, name: "Pietro's Pizzeria", bankCategory: "FOOD_AND_DRINK", date: "2026-12-20" });
    const venmo = await d.arrive({ amount: 2000, name: "Sam Park", bankCategory: null, date: "2026-12-22", account: "venmo" });
    const before = await d.state();
    await d.ok({ kind: "paidBackFor", paymentRowId: venmo, from: { person: d.person("sam") }, picks: [{ rowId: pietros, amount: 2000 }] });
    return { pietros, venmo, before, sam: { rowId: pietros, person: d.person("sam") } };
  }

  test("Z1 the share a payback made says so, stored and read back; another share never does", async () => {
    const { pietros, venmo } = await samPaidForPietros();
    const state = await d.state();
    expect(state.ledger.labels[pietros]?.shares).toEqual([
      { person: ME, amount: -4000 },
      { person: d.person("sam"), amount: -2000, madeBy: venmo },
    ]);
    // A split you make yourself keeps it on Sam's share (he's still on the row), and adds none.
    await d.ok({ kind: "splitCustom", rowId: pietros, shares: [{ person: ME, amount: -3000 }, { person: d.person("sam"), amount: -2000 }, { person: d.person("jordan"), amount: -1000 }] });
    const split = (await d.state()).ledger.labels[pietros]?.shares;
    expect(split?.map((s) => s.madeBy)).toEqual([undefined, venmo, undefined]);
  });

  test("Z1 They weren't in this: one change unlinks and takes Sam off Pietro's, and one Undo brings both back", async () => {
    const { pietros, venmo, before, sam } = await samPaidForPietros();
    const paid = await d.state();
    const entry = await d.ok({ kind: "unlink", paymentRowId: venmo, share: sam, takeShare: true });
    expect(entry.what).toBe("Unlinked");
    expect(entry.before).toBe("Sam Park's $20.00 on Pietro's Pizzeria");
    expect(entry.after).toBe("Sam Park taken off Pietro's Pizzeria");
    const after = await d.state();
    expect(after.ledger.labels[pietros]?.shares).toEqual([{ person: ME, amount: -6000 }]);
    expect(after.ledger.settlements).toEqual(before.ledger.settlements);
    expect(leftOnPayment(after.ledger, venmo)).toBe(2000);
    expect(owedToYou(after.ledger)).toEqual(owedToYou(before.ledger));
    expect(check(after.ledger)).toEqual([]);
    // One Undo: the share and its link are back, exactly.
    const undone = await d.undo(entry.id);
    expect(undone.ok).toBe(true);
    const back = await d.state();
    expect(back.ledger.labels[pietros]).toEqual(paid.ledger.labels[pietros]);
    expect(back.ledger.settlements).toEqual(paid.ledger.settlements);
    expect(openOn(back.ledger, sam)).toBe(0);
  });

  test("Z1 Just unlink: Sam's share stays and he owes it; it's simply his now, and Undo links it again", async () => {
    const { pietros, venmo, sam } = await samPaidForPietros();
    const entry = await d.ok({ kind: "unlink", paymentRowId: venmo, share: sam });
    const after = await d.state();
    expect(after.ledger.labels[pietros]?.shares).toEqual([
      { person: ME, amount: -4000 },
      { person: d.person("sam"), amount: -2000 },
    ]);
    expect(openOn(after.ledger, sam)).toBe(2000);
    await d.undo(entry.id);
    const back = await d.state();
    expect(back.ledger.labels[pietros]?.shares[1]).toEqual({ person: d.person("sam"), amount: -2000, madeBy: venmo });
    expect(openOn(back.ledger, sam)).toBe(0);
  });

  test("Z3 taking a share off with a link is only for a share that link made: anything else is refused, and writes nothing", async () => {
    d = await december(testDb.db);
    // Alex's $70 Venmo is linked to his share of Ticketmaster, which you split yourself.
    const tickets = d.row("tickets");
    await d.ok({ kind: "splitCustom", rowId: tickets, shares: [{ person: ME, amount: -6000 }, { person: d.person("alex"), amount: -7000 }, { person: d.person("sam"), amount: -7000 }] });
    const alex = d.share("tickets", "alex");
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-tickets"), picks: [{ share: alex }] });
    const before = await d.state();
    expect(await d.refused({ kind: "unlink", paymentRowId: d.row("venmo-alex-tickets"), share: alex, takeShare: true })).toBe(
      "That share wasn't added by this payment, so it stays: just unlink it",
    );
    expect((await d.state()).ledger).toEqual(before.ledger);
  });

  test("Z2 making Sam's Venmo Income: They weren't in these takes the shares it made off in the same change; otherwise they stay, owed", async () => {
    const { pietros, venmo, sam } = await samPaidForPietros();
    const paid = await d.state();
    const kept = await d.ok({ kind: "setType", rowId: venmo, type: "Income" });
    let state = await d.state();
    expect(state.ledger.labels[pietros]?.shares.length).toBe(2);
    expect(openOn(state.ledger, sam)).toBe(2000);
    await d.undo(kept.id);
    const taken = await d.ok({ kind: "setType", rowId: venmo, type: "Income", takeShares: true });
    expect(taken.after).toBe("Income, Sam Park taken off Pietro's Pizzeria");
    state = await d.state();
    expect(state.ledger.labels[pietros]?.shares).toEqual([{ person: ME, amount: -6000 }]);
    expect(state.ledger.labels[venmo]?.type).toBe("Income");
    expect(state.loose[venmo]).toBeUndefined();
    await d.undo(taken.id);
    state = await d.state();
    expect(state.ledger.labels[pietros]).toEqual(paid.ledger.labels[pietros]);
    expect(state.ledger.settlements).toEqual(paid.ledger.settlements);
  });
});
