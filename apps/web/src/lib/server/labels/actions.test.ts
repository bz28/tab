import type { Db } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import type { SignedInUser } from "@/lib/server/session";

import { december, type December } from "./test-helpers";
import { rowVersion } from "@/lib/labels/drafts";

import { saveDraft } from "./drafts";
import { runPairing } from "./write-path";

/**
 * I1 for every server action: signed in as user B, every action
 * called with user A's ids is refused and leaves A's data as it was. The
 * actions are the real exports; only sign-in (who's calling) and the
 * database connection are the test's.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const calls: { user: SignedInUser | null; db: Db | null } = { user: null, db: null };

vi.mock("@/lib/server/session", () => ({
  authedAction:
    <Args extends unknown[], R>(action: (user: SignedInUser, ...args: Args) => Promise<R>) =>
    async (...args: Args) => {
      if (!calls.user) throw new Error("Sign in first");
      return action(calls.user, ...args);
    },
}));
vi.mock("@/lib/server/db", () => ({
  ownerDb: () => {
    if (!calls.db) throw new Error("no test database");
    return calls.db;
  },
}));

const actions = await import("./actions");
type Action = (...args: never[]) => Promise<unknown>;

describe.skipIf(!serverUrl)("I1 every label action touches only the caller's rows", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let a: December;
  let b: December;
  /** A's payment another way, and someone A added who's on nothing (so A could remove them). */
  let cashPaymentId = "";
  let riley = "";
  let aAdded = "";
  let ruleId = "";

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    calls.db = testDb.db;
    a = await december(testDb.db, "user-a");
    b = await december(testDb.db, "user-b");
    // Give A something to unlink, unsettle, unpair and undo.
    await a.ok({ kind: "splitEven", rowId: a.row("tickets"), people: [ME, a.person("alex"), a.person("sam")] });
    await a.ok({ kind: "link", paymentRowId: a.row("venmo-alex-tickets"), picks: [{ share: a.share("tickets", "alex") }] });
    await a.ok({ kind: "paidInCash", share: a.share("tickets", "sam") });
    await a.ok({ kind: "pairTransfer", hiddenRowId: a.row("chase-venmo-sushi"), countedRowId: a.row("venmo-sam-sushi") });
    // And a flag to mark handled: Alex's $160 Venmo paid his tacos share, then he left that split.
    await a.ok({ kind: "splitEven", rowId: a.row("dinner-tacos"), people: [ME, a.person("alex")] });
    await a.ok({ kind: "link", paymentRowId: a.row("venmo-alex-160"), picks: [{ share: a.share("dinner-tacos", "alex") }] });
    await a.ok({ kind: "removePerson", rowId: a.row("dinner-tacos"), person: a.person("alex") });
    cashPaymentId = (await a.ok({ kind: "paidAnotherWay", person: a.person("alex"), amount: 500, date: "2026-12-30", how: "Cash" })).entityId;
    riley = (await a.ok({ kind: "createPerson", name: "Riley Kim" })).entityId;
    // A rule of A's (B tries to edit, delete and preview it), and a payment it answers (B tries "Not this time").
    ruleId = (await a.ok({ kind: "makeRule", rowId: a.row("lilia-posted"), onlyAccount: false, sets: { type: null, category: { id: a.category("bars") } } })).entityId;
    // A row A added themselves (B tries to edit and delete it).
    aAdded = (await a.ok({ kind: "addRow", amount: -6000, date: "2026-12-12", name: "Dinner at Lupa", how: "Cash" })).entityId;
    // A's $36 bar tab asks which dropped pending tab it replaced (E4).
    await a.splitBarTabsThenDrop();
    // Pairing has run for both (as the sync would), so A has a tie to pick and running it again changes nothing.
    await runPairing(testDb.db, a.userId);
    await runPairing(testDb.db, b.userId);
    // A has a To review draft (B tries to read, change, clear and confirm it).
    const aState = await a.state();
    const drafted = await saveDraft(testDb.db, a.userId, a.row("whole-foods"), { answer: { kind: "justMe", rowId: a.row("whole-foods") } }, { version: rowVersion(aState, a.row("whole-foods")), amount: -8640 });
    if (!drafted.ok) throw new Error(drafted.error);
  });
  afterAll(async () => {
    calls.db = null;
    await testDb?.drop();
  });

  /** Each action, called with A's ids. Every exported action must be here (checked below). */
  const attempts = (): Record<string, unknown> => ({
    setType: { rowId: a.row("whole-foods"), type: "Transfer" },
    setCategory: { rowId: a.row("whole-foods"), categoryId: a.category("bars") },
    setNote: { rowId: a.row("whole-foods"), note: "mine now" },
    review: { rowId: a.row("whole-foods") },
    splitEven: { rowId: a.row("whole-foods"), people: [ME, a.person("alex")] },
    splitCustom: { rowId: a.row("whole-foods"), shares: [{ person: ME, amount: -8640 }] },
    justMe: { rowId: a.row("tickets") },
    notMine: { rowId: a.row("whole-foods"), people: [a.person("alex")] },
    addPerson: { rowId: a.row("tickets"), person: a.person("jordan") },
    removePerson: { rowId: a.row("tickets"), person: a.person("alex") },
    refund: { rowId: a.row("carbone-refund"), of: a.row("carbone") },
    link: { paymentRowId: a.row("venmo-alex-150"), picks: [{ share: a.share("tickets", "alex") }] },
    linkToPerson: { paymentRowId: a.row("venmo-alex-150"), person: a.person("alex") },
    unlink: { paymentRowId: a.row("venmo-alex-tickets"), share: a.share("tickets", "alex") },
    paidInCash: { share: a.share("tickets", "alex") },
    onMe: { share: a.share("tickets", "alex") },
    onMeFor: { person: a.person("alex"), amount: 100 },
    unsettle: { settlement: "cash", share: a.share("tickets", "sam") },
    setRestIsIncome: { paymentRowId: a.row("venmo-alex-tickets"), restIsIncome: true },
    notPayback: { paymentRowId: a.row("venmo-alex-tickets") },
    paidBackFor: { paymentRowId: a.row("venmo-alex-150"), from: { person: a.person("alex") }, picks: [{ rowId: a.row("whole-foods"), amount: 15000 }], leaveRest: true },
    paidAnotherWay: { person: a.person("alex"), amount: 100, date: "2026-12-30", how: "Cash" },
    removeCashPayment: { id: cashPaymentId },
    pairTransfer: { hiddenRowId: a.row("chase-venmo-32"), countedRowId: a.row("venmo-alex-32") },
    unpair: { hiddenRowId: a.row("chase-venmo-sushi") },
    keepPair: { hiddenRowId: a.row("chase-venmo-sushi"), amounts: { hidden: -3400, counted: -3200 } },
    pickTie: { rowId: a.row("chase-venmo-32"), pick: a.row("venmo-alex-32") },
    dismissLoose: { rowId: a.row("venmo-alex-160"), item: { kind: "link", share: a.share("dinner-tacos", "alex"), amount: 4000 } },
    takeOffDropped: { settlement: "link", share: a.share("tickets", "alex"), paymentRowId: a.row("venmo-alex-tickets") },
    pickPending: { postedRowId: a.row("bar-tab-posted"), pendingRowId: a.row("bar-tab-a") },
    findPairs: undefined,
    createCategory: { name: "Coffee", parentId: a.category("restaurants"), color: "amber" },
    renameCategory: { id: a.category("restaurants"), name: "Taken over" },
    setParent: { id: a.category("bars"), parentId: a.category("restaurants") },
    setColor: { id: a.category("bars"), color: "red" },
    archiveCategory: { id: a.category("bars"), archived: true },
    mergeCategory: { from: a.category("entertainment"), into: a.category("concerts") },
    mapBankCategory: { name: "ENTERTAINMENT", categoryId: a.category("concerts") },
    createPerson: { name: "Riley Fox" },
    renamePerson: { id: a.person("alex"), name: "Not Alex" },
    forgetName: { name: "Alex C" },
    setVenmoHandle: { id: a.person("alex"), handle: "taken-over" },
    deletePerson: { id: riley },
    setStartingBalance: { person: a.person("alex"), amount: 100, date: "2026-11-30" },
    removeStartingBalance: { id: a.ids.startingBalances["alex-before-tab"] },
    addRow: { amount: -1500, date: "2026-12-20", name: "Cab", how: "Cash" },
    editRow: { rowId: aAdded, amount: -1, date: "2026-12-12", name: "Taken over", how: "Cash" },
    deleteRow: { rowId: aAdded },
    makeRule: { rowId: a.row("whole-foods"), onlyAccount: false, sets: { type: "Transfer", category: null } },
    editRule: { id: ruleId, accountId: null, sets: { type: "Transfer", category: null } },
    deleteRule: { id: ruleId },
    notThisTime: { rowId: a.row("lilia-posted") },
    previewRule: { kind: "editRule", id: ruleId, accountId: null, sets: { type: "Transfer", category: null } },
    preview: { kind: "splitEven", rowId: a.row("whole-foods"), people: [ME, a.person("alex")] },
    saveDraft: { rowId: a.row("whole-foods"), draft: { answer: { kind: "splitEven", rowId: a.row("whole-foods"), people: [ME, a.person("alex")] } }, seen: { version: "0000000000000000", amount: -8640 } },
    clearDraft: a.row("whole-foods"),
    previewConfirm: [a.row("whole-foods")],
    readDrafts: undefined,
    confirm: [a.row("whole-foods")],
    undo: "", // filled in with A's newest history entry
    undoSave: { entries: [], drafts: [{ rowId: a.row("whole-foods"), draft: { answer: { kind: "splitEven", rowId: a.row("whole-foods"), people: [ME, a.person("alex")] } } }] }, // entries: A's newest
    history: { rowId: a.row("tickets") },
    readScreen: { screen: "row", rowId: a.row("tickets") },
    moreActivity: { query: "", after: { date: "2026-12-31", row: { id: a.row("tickets"), postedDate: "2026-12-31", name: "Ticketmaster", amount: -18000 } } },
    activityCount: `?person=${a.person("alex")}`,
    moneyIn: undefined,
  });

  test("I1 every exported action has an isolation case", () => {
    expect(Object.keys(actions).sort()).toEqual(Object.keys(attempts()).sort());
  });

  test("I1 signed out, every action refuses before it runs", async () => {
    calls.user = null;
    for (const [name, fn] of Object.entries(actions)) {
      await expect((fn as Action)(...([attempts()[name]] as never[])), name).rejects.toThrow("Sign in first");
    }
  });

  test("I1 user B calling every action with user A's ids changes nothing of A's and sees nothing of A's", async () => {
    const aBefore = await a.state();
    // A really has the flag B tries to mark handled, and A could mark it (so B's refusal means something).
    const handled = attempts().dismissLoose as { rowId: string; item: unknown };
    expect(aBefore.loose[handled.rowId]).toEqual([handled.item]);
    expect(await (await import("./write-path")).preview(testDb.db, a.userId, { kind: "dismissLoose", ...handled })).toMatchObject({ ok: true, changed: true });
    const bBefore = await b.state();
    const entry = (await import("./write-path")).history;
    const aEntries = await entry(testDb.db, a.userId);
    const newest = aEntries.at(-1)?.id ?? "";
    const cases = { ...attempts(), undo: newest, undoSave: { ...(attempts().undoSave as object), entries: [newest] } };

    calls.user = { id: b.userId, name: "B", email: "user-b@example.com" };
    for (const [name, input] of Object.entries(cases)) {
      const result = await (actions[name as keyof typeof actions] as Action)(...([input] as never[]));
      if (name === "history") {
        expect(result, name).toEqual({ entries: [], here: [] });
      } else if (name === "activityCount") {
        // Counted over B's rows only: A's person is no one of B's, so nothing matches.
        expect(result, name).toBe(0);
      } else if (name === "findPairs") {
        // B's run sees only B's rows: nothing of A's in what it returns.
        const json = JSON.stringify(result);
        for (const id of Object.values(a.ids.rows)) expect(json, name).not.toContain(id);
      } else if (name === "readScreen" || name === "moreActivity" || name === "moneyIn") {
        // B reads only B's: none of A's ids show up (past the screen's key, which is B's own question, said back).
        const json = JSON.stringify({ ...(result as object), key: null });
        for (const id of [...Object.values(a.ids.rows), ...Object.values(a.ids.people), ...Object.values(a.ids.categories)]) expect(json, name).not.toContain(id);
      } else if (name === "readDrafts") {
        // B reads only B's drafts: none.
        expect(result, name).toEqual([]);
      } else if (name === "clearDraft") {
        // Clearing is "no draft of yours on that row": B has none there, so it's done, and A's draft is untouched (checked below).
        expect(result, name).toEqual({ ok: true });
      } else if (name === "confirm" || name === "previewConfirm") {
        // B's Confirm only ever sees B's drafts: A's draft isn't one of them.
        expect(result, name).toMatchObject({ confirmed: [], refused: [], entries: [] });
      } else if (name === "createPerson" || name === "addRow") {
        // Making someone or a row new can't touch A: it lands in B's own data.
        expect(result, name).toMatchObject({ ok: true });
      } else {
        expect(result, name).toMatchObject({ ok: false });
      }
    }
    expect(await a.state(), "A's data").toEqual(aBefore);
    expect((await a.view()).drafts, "A's drafts").toEqual([expect.objectContaining({ rowId: a.row("whole-foods"), draft: { answer: { kind: "justMe", rowId: a.row("whole-foods") } } })]);
    expect(await entry(testDb.db, a.userId), "A's history").toEqual(aEntries);
    // B's own data changed only by what B created for itself.
    const bAfter = await b.state();
    expect(bAfter.ledger.labels).toEqual(bBefore.ledger.labels);
    expect(bAfter.ledger.settlements).toEqual(bBefore.ledger.settlements);
    calls.user = null;
  });

  test("I1 an action can't be pointed at another user by passing a user id", async () => {
    calls.user = { id: b.userId, name: "B", email: "user-b@example.com" };
    const result = await (actions.review as Action)(...([{ rowId: a.row("tickets"), userId: a.userId }] as never[]));
    expect(result).toEqual({ ok: false, error: "That change isn't one Tab knows" });
    calls.user = null;
  });
});
