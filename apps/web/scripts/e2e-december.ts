/**
 * Screen tests only: gives one signed-up test account a fresh made-up
 * December. Everything the account had (rows, labels, history) is wiped
 * first, then the month is loaded and labeled exactly as `seed:december`
 * does. Prints the fixture id → database id maps as JSON, so a test can find
 * "tickets" by its fixture name. Fake data only.
 *
 *   DATABASE_URL=... tsx --conditions=react-server scripts/e2e-december.ts <email> [--wipe-only]
 *
 * `--wipe-only` leaves the account empty (a test hands it back that way).
 * `--long-names` gives Alex, Entertainment and the Sapphire card long names.
 * `--no-rows` keeps December's accounts but no rows (connected, nothing synced yet).
 * `--split-history` adds Los Tacos twice more: Nov 25, split with Alex (so with Dec 10's
 * split, twice), and Dec 2, new: To review's first card, with Alex pre-ticked (M5).
 * `--new-sender` adds Island Grind −$173.65 (Dec 26) and a Venmo +$47.00 from Sean Diaz, someone
 * Tab doesn't know yet, with its note in the name as Plaid sends it (Dec 28): the money-in card's "What did
 * Sean pay you back for?" (N2).
 * `--reviewed <fixture row id>` marks that row reviewed through the write path: out of To review, so Link on its
 * screen opens the Link sheet (a row still in To review opens its card).
 * `--pair-amounts` has the bank send a new version of Chase's VENMO PAYMENT −$32.00 (paired with Sam's −$32.00 Venmo)
 * at −$34.00, as the sync does (labels carried over, the old version stepped down): the pair's "Still the same money?"
 * card (D14).
 * `--pair-dropped` adds Jordan's −$21.00 Venmo for ramen (Dec 18) and Chase's pending VENMO PAYMENT −$21.00 that funded it,
 * paired by hand through the write path; then the bank drops the Chase row on Dec 20 and nothing posts: eleven days
 * later, on the fixed today, the Venmo asks "Still the same money?" because the pending side never went through (D15).
 * `--more-people` adds six more friends through the write path, after the three: more than the faces show at once,
 * one with an accent (Chloé Martin), for the people picker (S2–S4).
 * `--food-group` files Restaurants, Groceries and Bars under a new Food & drink, through the write path, so Insights
 * has a category with subcategories to open (Y8–Y10).
 * `--kalshi` adds made-up Kalshi payments on Chase Checking, as the bank sends them (one payee, money both ways): −$250.00
 * and +$500.00 on Dec 29, −$120.00 Dec 17, +$180.00 Dec 12, and from before your start date −$80.00 Nov 20 and +$230.00
 * Nov 17; and two you changed yourself: −$60.00 Dec 2 split with Alex, and +$40.00 Oct 30 you put in Gifts. For
 * payee rules (RU18–RU23).
 * `--amex` connects a second bank with a long name, American Express (Amex Gold Card ··1008), with one Restaurants
 * dinner on it, Don Angie −$186.40 (Dec 30), still in To review: where a list's short name and the card's category
 * pill must never be cut (T19, W13).
 */
import { createDb, encryptToken, schema as s, withUser } from "@tab/db";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";

import { labelDecember, loadDecember } from "@/lib/server/labels/december";
import { change } from "@/lib/server/labels/write-path";
import { carryLabels } from "@/lib/server/plaid/carry";
import { ME } from "@tab/ledger";

const email = process.argv[2] ?? "";
const LONG = {
  person: "Alexandria Catherine Montgomery-Smithson",
  category: "Entertainment and late-night concerts downtown",
  account: "Chase Sapphire Preferred Visa Signature Card",
};
// Only the accounts the screen tests make (e2e/fixtures.ts): this wipes everything an account has.
if (!/^demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@example\.com$/.test(email)) {
  throw new Error("e2e-december: only the screen tests' own demo-<uuid>@example.com accounts");
}
// Fake friends only: never split with on December's rows, so they come after Alex, Sam and Jordan, in this order.
const MORE_PEOPLE = ["Riley Kim", "Morgan Diaz", "Taylor Brooks", "Chloé Martin", "Priya Shah", "Casey Nguyen"];
const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  const [user] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email));
  if (!user) throw new Error("e2e-december: no such test account");
  // Children before parents, so every foreign key holds as it goes.
  const tables = [
    s.reviewDrafts,
    s.labelEvents,
    s.payeeRules,
    s.transferPairs,
    s.onMeMarks,
    s.links,
    s.cashPayments,
    s.shares,
    s.labels,
    s.startingBalances,
    s.personNames,
    s.people,
    s.bankCategoryMappings,
    s.categories,
    s.transactions,
    s.accounts,
    s.plaidItems,
  ];
  await db.transaction(async (tx) => {
    for (const t of tables) await tx.delete(t).where(eq(t.userId, user.id));
  });
  if (!process.argv.includes("--wipe-only")) {
    const ids = await loadDecember(db, user.id);
    await labelDecember(db, user.id, ids);
    if (process.argv.includes("--long-names")) {
      // J8's long-name check: names as long as real ones get, on a person, a category and an account.
      await db.update(s.people).set({ name: LONG.person }).where(eq(s.people.id, ids.people["alex"] ?? ""));
      await db.update(s.categories).set({ name: LONG.category }).where(eq(s.categories.id, ids.categories["entertainment"] ?? ""));
      await db.update(s.accounts).set({ name: LONG.account }).where(eq(s.accounts.id, ids.accounts["sapphire"] ?? ""));
    }
    if (process.argv.includes("--split-history")) {
      const tacos = (id: string, postedDate: string) => ({
        userId: user.id,
        accountId: ids.accounts["sapphire"] ?? "",
        provider: "fixture",
        providerTransactionId: id,
        amountCents: -9000,
        currency: "USD",
        postedDate,
        pending: false,
        merchant: "Los Tacos No. 1",
        bankCategory: "Restaurants",
        raw: { fixture: true, name: "Los Tacos No. 1" },
      });
      const added = await db.insert(s.transactions).values([tacos("tacos-nov", "2026-11-25"), tacos("tacos-new", "2026-12-02")]).returning({ id: s.transactions.id, key: s.transactions.providerTransactionId });
      for (const r of added) ids.rows[r.key] = r.id;
      const split = await change(db, user.id, "user", { kind: "splitEven", rowId: ids.rows["tacos-nov"] ?? "", people: [ME, ids.people["alex"] ?? ""] });
      if (!split.ok) throw new Error(`e2e-december: ${split.error}`);
    }
    if (process.argv.includes("--new-sender")) {
      const arrive = (id: string, account: string, amountCents: number, postedDate: string, merchant: string) => ({
        userId: user.id,
        accountId: ids.accounts[account] ?? "",
        provider: "fixture",
        providerTransactionId: id,
        amountCents,
        currency: "USD",
        postedDate,
        pending: false,
        merchant,
        bankCategory: amountCents < 0 ? "Restaurants" : null,
        raw: { fixture: true, name: merchant },
      });
      const added = await db
        .insert(s.transactions)
        .values([arrive("island-grind", "sapphire", -17365, "2026-12-26", "Island Grind"), arrive("venmo-sean-47", "venmo", 4700, "2026-12-28", 'Sean Diaz "coffee run ☕"')])
        .returning({ id: s.transactions.id, key: s.transactions.providerTransactionId });
      for (const r of added) ids.rows[r.key] = r.id;
    }
    if (process.argv.includes("--pair-amounts")) {
      const oldId = ids.rows["chase-venmo-sushi"] ?? "";
      await withUser(db, user.id, async (tx) => {
        const [old] = await tx.select().from(s.transactions).where(eq(s.transactions.id, oldId));
        if (!old) throw new Error("e2e-december: no Chase sushi row");
        const { id: _, createdAt: _c, ...rest } = old;
        const [next] = await tx
          .insert(s.transactions)
          .values({ ...rest, version: old.version + 1, amountCents: -3400, raw: { fixture: true, name: old.merchant, amount: 34 } })
          .returning({ id: s.transactions.id });
        if (!next) throw new Error("e2e-december: the new version wasn't written");
        await carryLabels(tx, user.id, [{ fromRowId: oldId, toRowId: next.id }]);
        await tx.update(s.transactions).set({ supersededById: next.id }).where(eq(s.transactions.id, oldId));
        ids.rows["chase-venmo-sushi"] = next.id;
      });
    }
    if (process.argv.includes("--pair-dropped")) {
      const arrive = (id: string, account: string, pending: boolean, merchant: string) => ({
        userId: user.id,
        accountId: ids.accounts[account] ?? "",
        provider: "fixture",
        providerTransactionId: id,
        amountCents: -2100,
        currency: "USD",
        postedDate: "2026-12-18",
        pending,
        merchant,
        bankCategory: "TRANSFER_OUT",
        raw: { fixture: true, name: merchant },
      });
      const added = await db
        .insert(s.transactions)
        .values([arrive("chase-venmo-ramen", "checking", true, "VENMO PAYMENT"), arrive("venmo-jordan-ramen", "venmo", false, 'Jordan Lee "ramen"')])
        .returning({ id: s.transactions.id, key: s.transactions.providerTransactionId });
      for (const r of added) ids.rows[r.key] = r.id;
      const paired = await change(db, user.id, "user", { kind: "pairTransfer", hiddenRowId: ids.rows["chase-venmo-ramen"] ?? "", countedRowId: ids.rows["venmo-jordan-ramen"] ?? "" });
      if (!paired.ok) throw new Error(`e2e-december: ${paired.error}`);
      // The bank drops the pending Chase row on Dec 20, as its sync would, and nothing posts in its place.
      await db
        .update(s.transactions)
        .set({ removed: true, removedAt: "2026-12-20T14:00:00.000Z" })
        .where(eq(s.transactions.id, ids.rows["chase-venmo-ramen"] ?? ""));
    }
    if (process.argv.includes("--more-people")) {
      for (const name of MORE_PEOPLE) {
        const made = await change(db, user.id, "user", { kind: "createPerson", name });
        if (!made.ok) throw new Error(`e2e-december: ${made.error}`);
      }
    }
    if (process.argv.includes("--food-group")) {
      const made = await change(db, user.id, "user", { kind: "createCategory", name: "Food & drink", parentId: null, color: "amber" });
      if (!made.ok) throw new Error(`e2e-december: ${made.error}`);
      const [food] = await db.select({ id: s.categories.id }).from(s.categories).where(and(eq(s.categories.userId, user.id), eq(s.categories.name, "Food & drink")));
      for (const sub of ["restaurants", "groceries", "bars"]) {
        const moved = await change(db, user.id, "user", { kind: "setParent", id: ids.categories[sub] ?? "", parentId: food?.id ?? null });
        if (!moved.ok) throw new Error(`e2e-december: ${moved.error}`);
      }
      ids.categories["food"] = food?.id ?? "";
    }
    if (process.argv.includes("--kalshi")) {
      const kalshi = (id: string, amountCents: number, postedDate: string) => ({
        userId: user.id,
        accountId: ids.accounts["checking"] ?? "",
        provider: "fixture",
        providerTransactionId: id,
        amountCents,
        currency: "USD",
        postedDate,
        pending: false,
        merchant: "Kalshi",
        bankCategory: "ENTERTAINMENT",
        raw: { fixture: true, name: "Kalshi", personal_finance_category: { primary: "ENTERTAINMENT", detailed: "ENTERTAINMENT_CASINOS_AND_GAMBLING" } },
      });
      const added = await db
        .insert(s.transactions)
        .values([
          kalshi("kalshi-dec29", -25000, "2026-12-29"),
          kalshi("kalshi-payout-dec29", 50000, "2026-12-29"),
          kalshi("kalshi-dec17", -12000, "2026-12-17"),
          kalshi("kalshi-payout-dec12", 18000, "2026-12-12"),
          kalshi("kalshi-dec2", -6000, "2026-12-02"),
          kalshi("kalshi-nov20", -8000, "2026-11-20"),
          kalshi("kalshi-payout-nov17", 23000, "2026-11-17"),
          kalshi("kalshi-payout-oct30", 4000, "2026-10-30"),
        ])
        .returning({ id: s.transactions.id, key: s.transactions.providerTransactionId });
      for (const r of added) ids.rows[r.key] = r.id;
      for (const c of [
        { kind: "splitEven", rowId: ids.rows["kalshi-dec2"] ?? "", people: [ME, ids.people["alex"] ?? ""] },
        { kind: "setCategory", rowId: ids.rows["kalshi-payout-oct30"] ?? "", categoryId: ids.categories["gifts"] ?? "" },
      ] as const) {
        const done = await change(db, user.id, "user", c);
        if (!done.ok) throw new Error(`e2e-december: ${done.error}`);
      }
    }
    if (process.argv.includes("--amex")) {
      await withUser(db, user.id, async (tx) => {
        const [login] = await tx
          .insert(s.plaidItems)
          .values({
            userId: user.id,
            plaidItemId: `fixture-amex-${randomBytes(6).toString("hex")}`,
            institutionName: "American Express",
            accessTokenEncrypted: encryptToken("fixture-not-a-token", randomBytes(32).toString("base64")),
            connectedAt: new Date("2026-12-08T09:10:00-05:00"),
            historyStatus: "complete",
          })
          .returning({ id: s.plaidItems.id });
        const [gold] = await tx
          .insert(s.accounts)
          .values({ userId: user.id, plaidItemId: login?.id ?? "", plaidAccountId: `fixture-amex-gold-${user.id}`, name: "Amex Gold Card", mask: "1008", type: "credit", subtype: "credit card", currency: "USD" })
          .returning({ id: s.accounts.id });
        ids.accounts["amex"] = gold?.id ?? "";
        const [dinner] = await tx
          .insert(s.transactions)
          .values({
            userId: user.id,
            accountId: gold?.id ?? "",
            provider: "fixture",
            providerTransactionId: "amex-don-angie",
            amountCents: -18640,
            currency: "USD",
            postedDate: "2026-12-30",
            pending: false,
            merchant: "Don Angie",
            // The bank's words as the made-up December's own rows have them, so it lands in Restaurants.
            bankCategory: "RESTAURANTS",
            raw: { fixture: true, name: "Don Angie" },
          })
          .returning({ id: s.transactions.id });
        ids.rows["amex-don-angie"] = dinner?.id ?? "";
      });
    }
    const reviewed = process.argv.indexOf("--reviewed");
    if (reviewed !== -1) {
      const rowId = ids.rows[process.argv[reviewed + 1] ?? ""] ?? "";
      const done = await change(db, user.id, "user", { kind: "review", rowId });
      if (!done.ok) throw new Error(`e2e-december: ${done.error}`);
    }
    if (process.argv.includes("--no-rows")) {
      // Everything that hangs off rows, then the rows: the accounts stay, as right after connecting.
      const rowTables = [s.labelEvents, s.transferPairs, s.onMeMarks, s.links, s.cashPayments, s.shares, s.labels, s.startingBalances, s.transactions];
      await db.transaction(async (tx) => {
        for (const t of rowTables) await tx.delete(t).where(eq(t.userId, user.id));
      });
    }
    process.stdout.write(JSON.stringify(ids));
  }
} finally {
  await close();
}
