import { schema as s, withUser, type Db } from "@tab/db";
import { beforeTabRows } from "@tab/fixtures";
import { ME, openOn, type ShareRef } from "@tab/ledger";
import { eq, inArray } from "drizzle-orm";

import type { Change } from "@/lib/labels/changes";
import type { TabState } from "@/lib/labels/state";

import { addRows, bankDrops, loadDecember, type DecemberIds } from "./december";
import { screenOf } from "@/lib/server/screens/screens";
import type { ScreenKey, TabView } from "@/lib/tab/screen";

import { fromRowType } from "./load";
import { readTab, type TabRead } from "./read";
import { change, historyWithVersions, onOf, runPairing, undo, type HistoryEntry } from "./write-path";

/** A fresh fake user with the made-up December loaded, and short ways to change and read it. Tests only. */
export async function december(db: Db, name = `demo-${crypto.randomUUID().slice(0, 8)}`) {
  const [user] = await db.insert(s.users).values({ name, email: `${name}@example.com` }).returning({ id: s.users.id });
  if (!user) throw new Error("no user");
  const ids = await loadDecember(db, user.id);
  await bankDrops(db, user.id, ids);
  const row = (id: string) => need(ids.rows, id);
  const person = (id: string) => (id === "me" ? ME : need(ids.people, id));
  const category = (id: string) => need(ids.categories, id);
  return {
    userId: user.id,
    ids,
    row,
    person,
    category,
    share: (rowId: string, personId: string): ShareRef => ({ rowId: row(rowId), person: person(personId) }),
    /** Make a change that must work; returns its history entry. */
    async ok(c: Change): Promise<HistoryEntry> {
      const result = await change(db, user.id, "user", c);
      if (!result.ok) throw new Error(`refused: ${result.error}`);
      if (!result.entry) throw new Error("changed nothing");
      return result.entry;
    },
    /** Make a change that must be refused; returns why. */
    async refused(c: Change | unknown): Promise<string> {
      const result = await change(db, user.id, "user", c);
      if (result.ok) throw new Error("expected a refusal");
      return result.error;
    },
    change: (c: Change | unknown) => change(db, user.id, "user", c),
    /** A row's history as its screen shows it: each entry with the row it was made on, when that's another row (`onOf`). */
    async historyShown(rowId: string) {
      const { entries, versions, others } = await historyWithVersions(db, user.id, rowId);
      const state = (await readTab(db, user.id)).state;
      return entries.map((e) => ({ ...e, ...onOf(state, e, rowId, versions, others, TODAY.slice(0, 4)) }));
    },
    undo: (entryId: string) => undo(db, user.id, "user", entryId),
    view: (range: { from?: string; to?: string } = {}) => readTab(db, user.id, range),
    /** A screen as the browser gets it: only what it shows. */
    screen: async (key: ScreenKey = { screen: "shell" }) => screenFrom(await readTab(db, user.id), key),
    state: async (): Promise<TabState> => (await readTab(db, user.id)).state,
    open: async (ref: ShareRef) => openOn((await readTab(db, user.id)).state.ledger, ref),
    december: () => readTab(db, user.id, { from: "2026-12-01", to: "2026-12-31" }),
    /**
     * E4 as the made-up December tells it: both pending bar tabs split with Sam while the bank still showed them,
     * then dropped, so the $36 row asks which one it replaced.
     */
    async splitBarTabsThenDrop() {
      const tabs = [row("bar-tab-a"), row("bar-tab-b")];
      await withUser(db, user.id, (tx) => tx.update(s.transactions).set({ removed: false }).where(inArray(s.transactions.id, tabs)));
      for (const rowId of tabs) {
        const result = await change(db, user.id, "user", { kind: "splitEven", rowId, people: [ME, person("sam")] });
        if (!result.ok) throw new Error(`refused: ${result.error}`);
      }
      await bankDrops(db, user.id, ids);
    },
    /** November's money in and transfers from before your start date (`beforeTabRows`), as the bank sent them, then pairing as the sync runs it. */
    async addNovember() {
      await addRows(db, user.id, ids, beforeTabRows);
      await runPairing(db, user.id);
    },
    /** The bank's next version of a row, as the sync stores it (the same provider id, the next version; the old one superseded). Its id. */
    async nextVersion(rowId: string) {
      return withUser(db, user.id, async (tx) => {
        const [old] = await tx.select().from(s.transactions).where(eq(s.transactions.id, rowId));
        if (!old) throw new Error("no row");
        const { id: _, createdAt: _c, supersededById: _s, ...rest } = old;
        const [next] = await tx.insert(s.transactions).values({ ...rest, version: old.version + 1 }).returning({ id: s.transactions.id });
        if (!next) throw new Error("no next version");
        await tx.update(s.transactions).set({ supersededById: next.id }).where(eq(s.transactions.id, rowId));
        return next.id;
      });
    },
    /** The bank dropped a row (a pending one it swapped out), as the sync marks it: removed, never superseded. */
    dropByBank: (rowId: string) => withUser(db, user.id, (tx) => tx.update(s.transactions).set({ removed: true }).where(eq(s.transactions.id, rowId))),
    /** Transfer pairing, as the sync runs it after rows arrive. */
    pair: () => runPairing(db, user.id),
    /** A new row arriving as the sync would store it (tests G6, G7, D5): on the card unless `account` says. */
    async arrive(fields: { amount: number; name: string; bankCategory: string | null; date: string; authorizedDate?: string; account?: string; namedAccount?: string; raw?: Record<string, unknown> }) {
      return withUser(db, user.id, async (tx) => {
        const [r] = await tx
          .insert(s.transactions)
          .values({
            userId: user.id,
            accountId: need(ids.accounts, fields.account ?? "sapphire"),
            provider: "fixture",
            providerTransactionId: `arrived-${crypto.randomUUID()}`,
            amountCents: fields.amount,
            currency: "USD",
            postedDate: fields.date,
            ...(fields.authorizedDate ? { authorizedDate: fields.authorizedDate } : {}),
            pending: false,
            merchant: fields.name,
            bankCategory: fields.bankCategory,
            namedAccount: fields.namedAccount ?? null,
            raw: fields.raw ?? { fixture: true },
          })
          .returning({ id: s.transactions.id });
        if (!r) throw new Error("no row");
        return r.id;
      });
    },
  };
}

export type December = Awaited<ReturnType<typeof december>>;
export type { DecemberIds };

function need(map: Record<string, string>, key: string): string {
  const v = map[key];
  if (!v) throw new Error(`no fixture id ${key}`);
  return v;
}

/** The made-up December's today, for the screens read in tests. */
export const TODAY = "2026-12-31";

/** A screen as the browser gets it (`screenOf`): only what it shows. */
export const screenFrom = (tab: TabRead, key: ScreenKey = { screen: "shell" }): TabView => screenOf(tab, key, TODAY);

/**
 * A screen holding every row (a slice that's the whole state), for tests of what the screens work out from a view,
 * whatever slice it is: the slice tests pin that each screen's slice answers the same as this.
 */
export function whole(tab: TabRead, key: ScreenKey = { screen: "shell" }): TabView {
  return { ...screenOf(tab, key, TODAY), state: tab.state, rows: tab.rows, place: Object.fromEntries(tab.state.ledger.rows.map((r, i) => [r.id, i])) };
}

/**
 * What a remap (or an archive, or a merge: `kind`) wrote on a row you never labeled before remaps stopped writing
 * labels: the row's as-is labels then (a type, the category, just you), in one history entry of its own. Tests only:
 * it's the old data `backToAsIs` puts back as is.
 */
export async function writeOldRemap(db: Db, userId: string, rowId: string, type: "Spending" | "Transfer", categoryId: string | null, kind = "mapBankCategory") {
  await withUser(db, userId, async (tx) => {
    const [row] = await tx.select({ amount: s.transactions.amountCents }).from(s.transactions).where(eq(s.transactions.id, rowId));
    const amount = row?.amount ?? 0;
    const labels = { type, categoryId, mode: "even", shares: [{ person: ME, amount }] };
    const stored = fromRowType(type);
    await tx
      .insert(s.labels)
      .values({ userId, transactionId: rowId, type: stored, categoryId, splitMode: "even" })
      .onConflictDoUpdate({ target: [s.labels.userId, s.labels.transactionId], set: { type: stored, categoryId, splitMode: "even" } });
    await tx.insert(s.shares).values({ userId, transactionId: rowId, personId: null, amountCents: amount, position: 0 });
    await tx.insert(s.labelEvents).values({
      userId,
      actor: "user",
      entity: kind,
      entityId: crypto.randomUUID(),
      before: [{ slot: { k: "labels", rowId } }],
      after: [{ slot: { k: "labels", rowId }, value: labels }],
      what: "Bank's category",
      beforeWords: "No category",
      afterWords: "a category",
    });
  });
}
