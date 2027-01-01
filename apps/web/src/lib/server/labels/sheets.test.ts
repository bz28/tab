import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { purchasesFor, purchasesWithDrafts, refundChoices } from "@/lib/labels/lists";
import { moneyInFor, openShares, peopleList, personSheet, rowSheet, shareSheet, splitSheetFor, waitingFrom } from "@/lib/labels/sheets";

import { december, whole, type December } from "./test-helpers";
import { NEW_YORK, suggestSplits, totals } from "@tab/ledger";

import { draftedState } from "@/lib/labels/drafts";
import { homeView } from "@/lib/server/screens/home";
import { filterRows } from "@/lib/server/screens/activity";
import { draftCardFor, draftedShareHref } from "@/lib/tab/review";
import { NO_CATEGORY, noFilters } from "@/lib/tab/views";

import { readTab } from "./read";
import { history, preview } from "./write-path";

/**
 * What the Split, Link, share and People screens read (lib/labels/sheets.ts)
 * and the live preview they ask for as you edit, on the made-up December
 * in a real Postgres. Named by case ID (docs/test_cases.md).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("the sheets", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));
  const ask = (c: unknown) => preview(testDb.db, d.userId, c);

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  test("N12 a person's Waiting to link: their money in with $X left that Tab knows is theirs, newest first; linked, Income, or from a name Tab doesn't know, it isn't", async () => {
    await fresh();
    const waiting = async (who: string) => waitingFrom(await d.state(), d.person(who)).map((m) => [m.id, m.date, m.left]);
    const ids = (...names: string[]) => names.map((n) => d.row(n));
    // Every Alex payment still unlinked, by his exact name (the Venmo's sender, the person in "Zelle from Alex Chen"), newest first.
    const alex = await waiting("alex");
    expect(alex.map(([, date]) => date)).toEqual(["2026-12-17", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-14", "2026-12-12", "2026-12-04"]);
    expect(new Set(alex.map(([id]) => id))).toEqual(
      new Set(ids("venmo-alex-100", "venmo-alex-40", "venmo-alex-120", "venmo-alex-160", "zelle-alex-110", "venmo-alex-150", "venmo-alex-tickets")),
    );
    // No one else's: Sam's own, and the Mobile deposit (no name) is no one's.
    expect((await waiting("sam")).map(([id]) => id)).toEqual(ids("venmo-sam-jan2"));
    const everyone = [...(await waiting("alex")), ...(await waiting("sam")), ...(await waiting("jordan"))].map(([id]) => id);
    expect(everyone).not.toContain(d.row("deposit"));

    // Linked in full: gone. Linked in part: what's left. (Alex owes $40.00 before Tab and $40.00 on Los Tacos.)
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "linkToPerson", paymentRowId: d.row("venmo-alex-40"), person: d.person("alex") });
    await d.ok({ kind: "linkToPerson", paymentRowId: d.row("venmo-alex-100"), person: d.person("alex") });
    const now = await waiting("alex");
    expect(now.map(([id]) => id)).not.toContain(d.row("venmo-alex-40"));
    expect(now.find(([id]) => id === d.row("venmo-alex-100"))).toEqual([d.row("venmo-alex-100"), "2026-12-17", 6000]);

    // Income (a gift) isn't waiting for a link.
    await d.ok({ kind: "setType", rowId: d.row("venmo-jordan-gift"), type: "Income" });
    expect(await waiting("jordan")).toEqual([]);

    // A name that's no longer theirs, nothing fuzzy: Sam renamed, his "Sam Park" Venmo isn't his until you say so...
    await d.ok({ kind: "renamePerson", id: d.person("sam"), name: "Samuel Park" });
    expect(await waiting("sam")).toEqual([]);
    // ...and once you say a "Sam Park" payment was Samuel's, that name is his, and what's left on it waits on his page.
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-sam-jan2"), picks: [{ share: d.share("tickets", "sam"), amount: 2000 }], sender: d.person("sam") });
    expect(await waiting("sam")).toEqual([[d.row("venmo-sam-jan2"), "2027-01-02", 5000]]);
  });

  test("J12 Home's Remind: the screens get only your own friends' Venmo usernames, and only the ones you saved", async () => {
    const other = await december(testDb.db);
    await fresh();
    const { venmoHandles } = await readTab(testDb.db, d.userId);
    expect(venmoHandles[d.person("alex")]).toBe("alex-chen-example");
    expect(d.person("jordan") in venmoHandles, "no username saved, no entry").toBe(false);
    expect(Object.keys(venmoHandles).some((id) => id === other.person("alex")), "another user's friend").toBe(false);
  });

  test("S8 W4 the Split sheet's faces are in the review card's order: the people you split with most first, not the order they were added", async () => {
    await fresh();
    const listed = (await d.state()).ledger.people.filter((p) => p.id !== ME).map((p) => p.id);
    // The person listed last is on more splits than anyone: three more rows with them.
    const most = listed.at(-1) ?? "";
    for (const row of ["dinner-tacos", "tickets", "nov-whole-foods"]) await d.ok({ kind: "splitEven", rowId: d.row(row), people: [ME, most] });
    const tab = await readTab(testDb.db, d.userId);
    const rowId = d.row("whole-foods");
    const sheet = (splitSheetFor(tab.state, rowId, tab.toReview)?.people ?? []).map((p) => p.id);
    // W4: weighed against the same To review as the card, so the card's order exactly.
    expect(sheet).toEqual(suggestSplits(tab.state.ledger, [...tab.toReview, rowId], NEW_YORK, tab.toReview)[rowId]?.order);
    expect(sheet[0]).toBe(most);
    expect(sheet).not.toEqual(listed);
  });

  test("S15 a share only drafted in To review is marked drafted, for that person only, and never in what's saved", async () => {
    await fresh();
    const saved = await d.state();
    const rowId = d.row("whole-foods");
    let n = 0;
    const planned = draftedState(saved, [{ rowId, draft: { answer: { kind: "splitEven", rowId, people: [ME, d.person("sam")] } } }], { who: "user", newId: () => `planned-${n++}` });
    const line = purchasesFor(planned, saved).find((p) => p.id === rowId);
    expect(line?.owedBy[d.person("sam")]).toBe(4320);
    expect(line?.drafted).toEqual([d.person("sam")]);
    // What's saved has no drafts: nothing is marked, there or on any other purchase.
    expect(purchasesFor(saved).every((p) => p.drafted.length === 0)).toBe(true);
    expect(purchasesFor(planned, saved).filter((p) => p.id !== rowId).every((p) => p.drafted.length === 0)).toBe(true);
  });

  test("S16 a saved share a draft would change is still saved: never called drafted, and outside To review it shows (and links) as saved", async () => {
    await fresh();
    const rowId = d.row("whole-foods");
    await d.ok({ kind: "splitCustom", rowId, shares: [{ person: ME, amount: -6640 }, { person: d.person("sam"), amount: -2000 }] });
    const saved = await d.state();
    let n = 0;
    const planned = draftedState(saved, [{ rowId, draft: { answer: { kind: "splitEven", rowId, people: [ME, d.person("sam")] } } }], { who: "user", newId: () => `planned-${n++}` });
    expect(purchasesFor(planned, saved).find((p) => p.id === rowId)?.drafted).toEqual([]);
    // Every row laid on as planned: the same as the drafts laid on the rows they touch (the slice tests pin that).
    const all = (s: typeof saved) => new Set(s.ledger.rows.map((r) => r.id));
    const outside = purchasesWithDrafts(purchasesFor(saved), saved, planned, all(saved)).find((p) => p.id === rowId);
    expect(outside?.owedBy[d.person("sam")]).toBe(2000);
    expect(outside?.drafted).toEqual([]);
    // A share only drafted shows outside too, marked, with what the draft would make.
    const jordan = draftedState(saved, [{ rowId: d.row("nov-whole-foods"), draft: { answer: { kind: "splitEven", rowId: d.row("nov-whole-foods"), people: [ME, d.person("jordan")] } } }], { who: "user", newId: () => `planned-${n++}` });
    const added = purchasesWithDrafts(purchasesFor(saved), saved, jordan, all(saved)).find((p) => p.id === d.row("nov-whole-foods"));
    expect(added?.drafted).toEqual([d.person("jordan")]);
    expect(added?.owedBy[d.person("jordan")]).toBe(4320);
  });

  test("S16 Open in To review goes to the card whose draft makes the share: a split drafted on the purchase, or a payback that grows the sender a share, never a card whose answer has nothing to do with it", async () => {
    await fresh();
    const tab = whole(await d.view());
    const seen = { version: "v", amount: 0 };
    const dl = d.row("whole-foods");
    const pay = d.row("venmo-alex-150");
    const sam = d.person("sam");
    const split = { rowId: dl, draft: { answer: { kind: "splitEven" as const, rowId: dl, people: [ME, sam] } }, seen, status: "ready" as const, why: null };
    expect(draftCardFor({ ...tab, drafts: [split] }, { rowId: dl, person: sam })).toBe(dl);
    // The purchase's own draft only sets a category (or says just me); a payment's payback is what grows Sam a share.
    const categoryOnly = { rowId: dl, draft: { answer: null, categoryId: d.category("groceries") }, seen, status: "ready" as const, why: null };
    const payback = {
      rowId: pay,
      draft: { answer: { kind: "paidBackFor" as const, paymentRowId: pay, from: { person: sam }, picks: [{ rowId: dl, amount: 2000 }], leaveRest: true } },
      seen,
      status: "ready" as const,
      why: null,
    };
    const both = { ...tab, drafts: [categoryOnly, payback] };
    expect(draftCardFor(both, { rowId: dl, person: sam })).toBe(pay);
    // From another payment's Link sheet (one out of To review): the same card.
    const outside = { ...both, toReview: both.toReview.filter((id) => id !== d.row("deposit")) };
    expect(draftedShareHref(outside, d.row("deposit"), { rowId: dl, person: sam })).toBe(`/review?row=${pay}`);
    // In To review as its own payback card: that card, where linking to the share is an answer too.
    const deposit = d.row("deposit");
    expect(draftedShareHref(both, deposit, { rowId: dl, person: sam })).toBe(`/review?row=${deposit}`);
    // In To review, but its card asks which payment it's the same money as, or which pending row it was: those cards
    // can't answer a payback, so the card that makes the share.
    const asks = (field: "tie" | "pendingPick", map: "ties" | "pendingPicks") =>
      ({ ...both, rows: both.rows.map((r) => (r.row.id === deposit ? { ...r, [field]: ["other"] } : r)), [map]: { ...both[map], [deposit]: ["other"] } }) as typeof both;
    expect(draftedShareHref(asks("tie", "ties"), deposit, { rowId: dl, person: sam })).toBe(`/review?row=${pay}`);
    expect(draftedShareHref(asks("pendingPick", "pendingPicks"), deposit, { rowId: dl, person: sam })).toBe(`/review?row=${pay}`);
  });

  test("C17 what closed a balance is the last settlement made, whatever day each one shows", async () => {
    const alex = () => d.person("alex");
    const tacos = () => d.share("dinner-tacos", "alex");
    const startingBalance = async () => ({ startingBalanceId: (await d.state()).ledger.startingBalances.find((b) => b.person === alex())!.id });
    const linkPayment = async () => d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: await startingBalance() }] });
    // Alex owes his $40.00 starting balance and half of Los Tacos. A payment linked first, then cash closes it: cash closed it.
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, alex()] });
    await linkPayment();
    await d.ok({ kind: "paidInCash", share: tacos() });
    let sheet = personSheet(await d.state(), alex())!;
    expect(sheet.card.owesYou).toBe(0);
    expect(sheet.closedBy).toEqual({ kind: "cash" });
    // Cash first, then the (earlier-dated) payment closes it: the payment closed it.
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, alex()] });
    await d.ok({ kind: "paidInCash", share: tacos() });
    await linkPayment();
    sheet = personSheet(await d.state(), alex())!;
    expect(sheet.card.owesYou).toBe(0);
    expect(sheet.closedBy).toEqual({ kind: "link", paymentRowId: d.row("venmo-alex-40") });
  });

  test("H6 a period reaching before your start date asks only about rows from it on (older ones are as the bank labeled them)", async () => {
    await fresh();
    const tab = await d.view();
    const december = homeView(tab, { kind: "month", from: "2026-12-01", to: "2026-12-31" }, "2026-12-29");
    expect(december.beforeTab).toBe("none");
    expect(december.needCategory.payments).toBeGreaterThan(0);
    const year = homeView(tab, { kind: "year", from: "2026-01-01", to: "2026-12-31" }, "2026-12-29");
    expect(year.beforeTab).not.toBe("none");
    expect(year.needCategory).toEqual(december.needCategory);
    const november = homeView(tab, { kind: "month", from: "2026-11-01", to: "2026-11-30" }, "2026-12-29");
    expect(november.needCategory).toEqual({ payments: 0, cents: 0 });
  });

  test("H6 the No category list is exactly what Home's No category adds up, a friend's share on you included", async () => {
    await fresh();
    const december = { kind: "month" as const, from: "2026-12-01", to: "2026-12-31" };
    const uncategorized = filterRows(await d.view(), { ...noFilters, ...december, category: NO_CATEGORY });
    const row = uncategorized.find((v) => v.labels.type === "Spending")!.row.id;
    // Not mine (all Alex's), then Alex's share put on you: your spend, with no share of yours.
    await d.ok({ kind: "notMine", rowId: row, people: [d.person("alex")] });
    await d.ok({ kind: "onMe", share: { rowId: row, person: d.person("alex") } });
    const tab = await d.view();
    const home = homeView(tab, december, "2026-12-29");
    const listed = filterRows(tab, { ...noFilters, ...december, category: NO_CATEGORY });
    expect(listed.map((v) => v.row.id)).toContain(row);
    expect(home.needCategory.payments).toBe(listed.length);
    const listedSpend = totals(tab.state.ledger, { ...december, tz: NEW_YORK, rows: new Set(listed.map((v) => v.row.id)) }).yourSpend;
    expect(listedSpend).toBe(home.needCategory.cents);
  });

  test("a preview plans and checks a change exactly as saving would, and writes nothing", async () => {
    await fresh();
    const before = await d.state();
    const even = await ask({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    expect(even).toMatchObject({ ok: true, changed: true });
    if (!even.ok) throw new Error("refused");
    expect(even.sheet?.shares.map((s) => s.amount)).toEqual([6667, 6667, 6666]);
    expect(await d.state(), "nothing saved").toEqual(before);
    expect(await history(testDb.db, d.userId)).toHaveLength(1); // only the starting balance from loading December
  });

  test("B custom amounts that don't add up: the preview names the gap, so Save waits", async () => {
    await fresh();
    const gap = await ask({ kind: "splitCustom", rowId: d.row("tickets"), shares: [{ person: ME, amount: -10000 }, { person: d.person("alex"), amount: -7000 }] });
    expect(gap).toEqual({ ok: false, error: "$30.00 left to place" });
  });

  test("C6 picking more than came in: the preview says \"$X over\"", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    const over = await ask({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex"), amount: 3000 }, { share: d.share("tickets", "sam"), amount: 2000 }] });
    expect(over).toEqual({ ok: false, error: "$10.00 over: a payment can't cover more than itself" });
  });

  test("D money that's one side of a transfer pair can't be linked: the preview says why, and it's never offered", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-transfer-in"), countedRowId: d.row("venmo-transfer-out") });
    const refused = await ask({ kind: "link", paymentRowId: d.row("chase-venmo-transfer-in"), picks: [{ share: d.share("tickets", "alex") }] });
    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).not.toBe("");
    expect(moneyInFor(await d.state(), d.person("alex")).map((m) => m.id)).not.toContain(d.row("chase-venmo-transfer-in"));
    expect(rowSheet(await d.state(), d.row("chase-venmo-transfer-in"))?.row.type).toBe("Transfer");
  });

  test("C10 a link to a person previews each piece, oldest first, and the $X left", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    const result = await ask({ kind: "linkToPerson", paymentRowId: d.row("venmo-alex-150"), person: d.person("alex") });
    if (!result.ok) throw new Error(result.error);
    expect(result.pieces.map((p) => [p.what, p.amount, p.open])).toEqual([
      ["What Alex owed before Tab", 4000, 0],
      ["Los Tacos No. 1", 4000, 0],
    ]);
    expect(result.sheet?.left).toBe(7000);
    // N14 on his page, the same debt inside a line: "for what Alex owed before Tab", never a capital mid-line.
    await d.ok({ kind: "linkToPerson", paymentRowId: d.row("venmo-alex-150"), person: d.person("alex") });
    const lines = personSheet(await d.state(), d.person("alex"))?.items.filter((i) => i.kind === "link").map((i) => (i.kind === "link" ? i.what : ""));
    expect(lines).toContain("what Alex owed before Tab");
  });

  test("C15 picks without amounts fill in tick order; one you typed stays as typed", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    const result = await ask({ kind: "link", paymentRowId: d.row("venmo-alex-100"), picks: [{ share: d.share("tickets", "alex") }, { share: d.share("tickets", "sam") }] });
    if (!result.ok) throw new Error(result.error);
    expect(result.pieces.map((p) => [p.name, p.amount, p.open])).toEqual([
      ["Alex Chen", 6667, 0],
      ["Sam Park", 3333, 3333],
    ]);
  });

  test("B3 J4 a payback whose share went away is flagged on the purchase and on the payment, with the payment to relink", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("alex"), d.person("jordan")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-jordan-gift"), picks: [{ share: d.share("whole-foods", "jordan") }] });
    const coming = await ask({ kind: "removePerson", rowId: d.row("whole-foods"), person: d.person("jordan") });
    if (!coming.ok) throw new Error(coming.error);
    expect(coming.sheet?.loose.map((l) => l.relink)).toEqual([`/activity/${d.row("venmo-jordan-gift")}/link`]);
    await d.ok({ kind: "removePerson", rowId: d.row("whole-foods"), person: d.person("jordan") });
    const state = await d.state();
    const purchase = rowSheet(state, d.row("whole-foods"));
    expect(purchase?.loose).toEqual([
      { kind: "link", key: expect.stringMatching(/^loose\|/), words: "Jordan Lee's $25.00 payback is no longer linked: the share it paid (Whole Foods) changed", relink: `/activity/${d.row("venmo-jordan-gift")}/link`, rowId: d.row("venmo-jordan-gift"), item: { kind: "link", share: d.share("whole-foods", "jordan"), amount: 2500 }, note: "No total changes on its own: relink it, or say it's handled.", handled: { kind: "dismissLoose", rowId: d.row("venmo-jordan-gift"), item: { kind: "link", share: d.share("whole-foods", "jordan"), amount: 2500 } } },
    ]);
    expect(purchase?.shares.map((s) => s.amount)).toEqual([4320, 4320]);
    expect(rowSheet(state, d.row("venmo-jordan-gift"))?.loose).toHaveLength(1);
    // Relinking from the payment clears the flag in both places.
    await d.ok({ kind: "linkToPerson", paymentRowId: d.row("venmo-jordan-gift"), person: d.person("alex") });
    const after = await d.state();
    expect(rowSheet(after, d.row("whole-foods"))?.loose).toEqual([]);
    expect(rowSheet(after, d.row("venmo-jordan-gift"))?.loose).toEqual([]);
  });

  test("B3 a payback that came loose because its payment became a refund is relinked on the share, not the refund", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex") }] });
    await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] });
    await d.ok({ kind: "refund", rowId: d.row("venmo-alex-40"), of: d.row("carbone") });
    const state = await d.state();
    const flag = rowSheet(state, d.row("tickets"))?.loose[0];
    expect(flag?.relink).toBe(`/activity/${d.row("tickets")}/share/${d.person("alex")}`);
    // And the refund's own sheet still carries the flag (the Link sheet shows it above "This is a refund").
    expect(rowSheet(state, d.row("venmo-alex-40"))?.loose.map((l) => l.relink)).toEqual([`/activity/${d.row("tickets")}/share/${d.person("alex")}`]);
    // Relinking on the share, from other money, answers the flag wherever it sits.
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("tickets", "alex") }] });
    const after = await d.state();
    expect(rowSheet(after, d.row("tickets"))?.loose).toEqual([]);
    expect(rowSheet(after, d.row("venmo-alex-40"))?.loose).toEqual([]);
  });

  test("B3 a loose payback whose share was removed: no Relink to a share that's gone, and \"It's handled\" clears the flag", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex") }] });
    await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] });
    await d.ok({ kind: "refund", rowId: d.row("venmo-alex-40"), of: d.row("carbone") });
    await d.ok({ kind: "removePerson", rowId: d.row("tickets"), person: d.person("alex") });
    const flags = rowSheet(await d.state(), d.row("tickets"))?.loose ?? [];
    expect(flags).toHaveLength(1);
    expect(flags[0]?.relink, "no Relink to a share that's gone").toBeUndefined();
    expect(flags[0]?.rowId, "the flag sits on the refund").toBe(d.row("venmo-alex-40"));
    // "It's handled" clears it, everywhere it shows.
    if (!flags[0]) throw new Error("no flag");
    await d.ok({ kind: "dismissLoose", rowId: flags[0].rowId, item: flags[0].item });
    const after = await d.state();
    expect(rowSheet(after, d.row("tickets"))?.loose).toEqual([]);
    expect(rowSheet(after, d.row("venmo-alex-40"))?.loose).toEqual([]);
  });

  test("B3 \"It's handled\" answers one flag, not the others on the same row, with history and undo", async () => {
    await fresh();
    // Alex's $150 Venmo pays his share of the tickets and of the tacos (C3); both splits change after.
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-150"), picks: [{ share: d.share("tickets", "alex"), amount: 5000 }, { share: d.share("dinner-tacos", "alex") }] });
    await d.ok({ kind: "removePerson", rowId: d.row("tickets"), person: d.person("alex") });
    await d.ok({ kind: "removePerson", rowId: d.row("dinner-tacos"), person: d.person("alex") });
    const onPayment = rowSheet(await d.state(), d.row("venmo-alex-150"))?.loose ?? [];
    expect(onPayment).toHaveLength(2);
    const tickets = rowSheet(await d.state(), d.row("tickets"))?.loose[0];
    if (!tickets) throw new Error("no flag");
    const entry = await d.ok({ kind: "dismissLoose", rowId: tickets.rowId, item: tickets.item });
    const after = await d.state();
    expect(rowSheet(after, d.row("tickets"))?.loose).toEqual([]);
    expect(rowSheet(after, d.row("dinner-tacos"))?.loose, "the other flag stays").toHaveLength(1);
    expect(rowSheet(after, d.row("venmo-alex-150"))?.loose).toHaveLength(1);
    expect(entry.what).toBe("Handled");
    expect(await d.refused({ kind: "dismissLoose", rowId: tickets.rowId, item: tickets.item })).toBe("That's already handled");
    await d.undo(entry.id);
    expect(rowSheet(await d.state(), d.row("venmo-alex-150"))?.loose).toHaveLength(2);
  });

  test("B3 C12 C13 settling the share in cash or on me answers its loose-payback flag too", async () => {
    for (const settle of ["paidInCash", "onMe"] as const) {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
      await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: d.share("tickets", "alex") }] });
      await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] });
      await d.ok({ kind: "refund", rowId: d.row("venmo-alex-40"), of: d.row("carbone") });
      expect(rowSheet(await d.state(), d.row("tickets"))?.loose, settle).toHaveLength(1);
      await d.ok({ kind: settle, share: d.share("tickets", "alex") });
      expect(rowSheet(await d.state(), d.row("venmo-alex-40"))?.loose, settle).toEqual([]);
      // Undo puts the flag back exactly (it's a slot like any other).
      const entries = await (await import("./write-path")).history(testDb.db, d.userId);
      await d.undo(entries.at(-1)?.id ?? "");
      expect(rowSheet(await d.state(), d.row("venmo-alex-40"))?.loose, settle).toHaveLength(1);
    }
  });

  test("C11 any money in can pay a share: the person's own first, then newest first; transfers and refunds never", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("card-payment-out"), countedRowId: d.row("card-payment-in") });
    await d.ok({ kind: "refund", rowId: d.row("carbone-refund"), of: d.row("carbone") });
    const list = moneyInFor(await d.state(), d.person("alex"));
    const theirs = list.filter((m) => m.theirs).map((m) => m.name);
    expect(theirs.every((n) => n.includes("Alex Chen"))).toBe(true);
    expect(list.slice(0, theirs.length).every((m) => m.theirs)).toBe(true);
    expect(list.some((m) => m.name === "Mobile deposit"), "a deposit counts").toBe(true);
    expect(list.some((m) => m.name === "Payment thank you" || m.name === "Carbone refund"), "not a transfer or a refund").toBe(false);
    const dates = list.filter((m) => m.theirs).map((m) => m.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  test("the Link sheet lists who owes you, each with their open shares oldest first", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    const alex = openShares(await d.state()).find((p) => p.person === d.person("alex"));
    expect(alex?.shares.map((s) => [s.what, s.open])).toEqual([
      ["What Alex owed before Tab", 4000],
      ["Los Tacos No. 1", 4000],
    ]);
    expect(alex?.owes).toBe(8000);
  });

  test("C12 C13 a share's sheet shows how it was settled: paid in cash, on me", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "paidInCash", share: d.share("tickets", "sam") });
    await d.ok({ kind: "onMe", share: d.share("tickets", "alex"), amount: 2000 });
    const state = await d.state();
    expect(shareSheet(state, d.row("tickets"), d.person("sam"))?.share).toMatchObject({ owed: 6666, open: 0, settled: [{ kind: "cash", amount: 6666 }] });
    expect(shareSheet(state, d.row("tickets"), d.person("alex"))?.share).toMatchObject({ open: 4667, settled: [{ kind: "onMe", amount: 2000 }] });
    expect(shareSheet(state, d.row("tickets"), ME), "your own share has no sheet").toBeNull();
  });

  test("H3 a person's card adds up all time, on me apart, with every share and payback newest first", async () => {
    await fresh();
    await d.ok({ kind: "splitCustom", rowId: d.row("tickets"), shares: [{ person: ME, amount: -6000 }, { person: d.person("alex"), amount: -7000 }, { person: d.person("sam"), amount: -7000 }] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-tickets"), picks: [{ share: d.share("tickets", "alex") }] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "onMe", share: d.share("dinner-tacos", "alex"), amount: 2000 });
    const state = await d.state();
    const alex = personSheet(state, d.person("alex"));
    // Paid for Alex: $40 before Tab + $70 tickets + $40 tacos − $20 on me = $130; paid back $70; owes $60.
    expect(alex?.card).toEqual({ person: d.person("alex"), paidFor: 13000, paidBack: 7000, onMe: 2000, owesYou: 6000 });
    expect(alex?.items.map((i) => i.kind)).toEqual(["onMe", "share", "link", "share", "startingBalance"]);
    expect(peopleList(state).people.find((p) => p.person === d.person("alex"))?.owesYou).toBe(6000);
    // The total is Home's "Owed to you · today": everyone's balance added up by the ledger.
    expect(peopleList(state).total).toBe((await d.view()).owedToYou.total);
    expect(personSheet(state, ME), "you have no person card").toBeNull();
  });

  test("R11 the charges a refund can be from are worked out in one pass, not a scan of every row per charge", async () => {
    await fresh();
    const state = await d.state();
    // Many more charges (copies of December's spending), then count how many times the rows are read.
    const spending = state.ledger.rows.filter((r) => r.amount < 0);
    const many = Array.from({ length: 40 }, (_, k) => spending.map((r) => ({ ...r, id: `${r.id}-copy-${k}` }))).flat();
    const rows = [...state.ledger.rows, ...many];
    let reads = 0;
    const counted = new Proxy(rows, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const big = { ...state, ledger: { ...state.ledger, rows: counted } };
    const choices = refundChoices(big, d.row("carbone-refund"));
    expect(choices?.charges.length).toBeGreaterThan(40);
    // Linear: a few passes over the rows. A scan per charge would be rows × charges (tens of thousands here).
    expect(reads).toBeLessThan(rows.length * 10);
  });
});
