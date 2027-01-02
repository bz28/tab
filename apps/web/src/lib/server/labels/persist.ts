import "server-only";

import { schema as s, type UserTx } from "@tab/db";
import { ME, nameKey, type Labels, type PayeeRule, type SenderName, type StartingBalance } from "@tab/ledger";
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";

import { ADDED_PROVIDER, type AddedRow, type CashPayment, type Category, type Loose, type PairedOver, type PairKept, type Patch, type SettlementValue, type Slot, type TabPerson, type Who } from "@/lib/labels/state";

import { fromRowType } from "./load";

/**
 * Writes a change's patches to Postgres, inside the write path's transaction.
 * Each slot maps to its table (labels and shares, links and on_me_marks,
 * categories…). Order matters for the foreign keys, so patches go in phases:
 * settlements are taken off first and put back last (they point at shares),
 * new categories, people and starting balances come before the labels that use
 * them, and removed ones go at the end, once nothing points at them.
 */

type PairedBy = "rule" | "user";
/** `owners`: who made each pair the patches leave (`pairOwners`), by its hidden row. */
type Ctx = { tx: UserTx; userId: string; who: Who; owners?: Map<string, PairedBy> };

const personCol = (person: string) => (person === ME ? null : person);

async function ensureLabelsRow({ tx, userId }: Ctx, rowId: string) {
  await tx.insert(s.labels).values({ userId, transactionId: rowId }).onConflictDoNothing({ target: [s.labels.userId, s.labels.transactionId] });
}

const labelsRow = ({ userId }: Ctx, rowId: string) => and(eq(s.labels.userId, userId), eq(s.labels.transactionId, rowId));

/**
 * Where untouched rows landed (`landed`), every patch of a change at once (a remap can keep hundreds of rows where
 * they are): one upsert of their labels rows, touching only those two columns.
 */
async function writeLanded({ tx, userId }: Ctx, patches: Patch[]) {
  const values = patches.flatMap((p) =>
    p.slot.k === "landed" ? [{ userId, transactionId: p.slot.rowId, landedKept: p.after !== undefined, landedCategoryId: (p.after as string | null | undefined) ?? null, updatedAt: new Date() }] : [],
  );
  if (values.length === 0) return;
  await tx
    .insert(s.labels)
    .values(values)
    .onConflictDoUpdate({
      target: [s.labels.userId, s.labels.transactionId],
      set: { landedKept: sql`excluded.landed_kept`, landedCategoryId: sql`excluded.landed_category_id`, updatedAt: sql`excluded.updated_at` },
    });
}

/** What pairs put on their rows (`pairedOver`), every patch of a change at once (a sync pairs a year of Venmo): one upsert, that column only. */
async function writePairedOver({ tx, userId }: Ctx, patches: Patch[]) {
  const values = patches.flatMap((p) => (p.slot.k === "pairedOver" ? [{ userId, transactionId: p.slot.rowId, pairedOver: (p.after as PairedOver | undefined) ?? null, updatedAt: new Date() }] : []));
  if (values.length === 0) return;
  await tx
    .insert(s.labels)
    .values(values)
    .onConflictDoUpdate({ target: [s.labels.userId, s.labels.transactionId], set: { pairedOver: sql`excluded.paired_over`, updatedAt: sql`excluded.updated_at` } });
}

/**
 * Every labels patch of a change at once (a merge can touch hundreds of rows):
 * one upsert of the labels rows, one read of their shares, then only the
 * shares that actually changed. Shares keep their ids (links point at them):
 * updated in place, new ones added, the rest dropped.
 */
async function writeLabels(ctx: Ctx, patches: { rowId: string; value: Labels | undefined }[]) {
  const { tx, userId } = ctx;
  if (patches.length === 0) return;
  const now = new Date();
  await tx
    .insert(s.labels)
    .values(
      patches.map(({ rowId, value }) => ({
        userId,
        transactionId: rowId,
        type: value ? fromRowType(value.type) : null,
        categoryId: value?.categoryId ?? null,
        splitMode: value?.mode ?? null,
        refundOfTransactionId: value?.refundOf ?? null,
        restIsIncome: value?.restIsIncome ?? false,
        toConfirm: value?.toConfirm ?? false,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [s.labels.userId, s.labels.transactionId],
      set: {
        type: sql`excluded.type`,
        categoryId: sql`excluded.category_id`,
        splitMode: sql`excluded.split_mode`,
        refundOfTransactionId: sql`excluded.refund_of_transaction_id`,
        restIsIncome: sql`excluded.rest_is_income`,
        toConfirm: sql`excluded.to_confirm`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
  const rowIds = patches.map((p) => p.rowId);
  const existing = await tx.select().from(s.shares).where(and(eq(s.shares.userId, userId), inArray(s.shares.transactionId, rowIds)));
  const inserts: (typeof s.shares.$inferInsert)[] = [];
  const drops: string[] = [];
  for (const { rowId, value } of patches) {
    const mine = existing.filter((e) => e.transactionId === rowId);
    const wanted = value?.shares ?? [];
    for (const [position, share] of wanted.entries()) {
      const personId = personCol(share.person);
      const found = mine.find((e) => e.personId === personId);
      const madeByTransactionId = share.madeBy ?? null;
      if (!found) inserts.push({ userId, transactionId: rowId, personId, amountCents: share.amount, position, madeByTransactionId });
      else if (found.amountCents !== share.amount || found.position !== position || found.madeByTransactionId !== madeByTransactionId) {
        await tx.update(s.shares).set({ amountCents: share.amount, position, madeByTransactionId }).where(eq(s.shares.id, found.id));
      }
    }
    for (const e of mine) if (!wanted.some((w) => personCol(w.person) === e.personId)) drops.push(e.id);
  }
  if (drops.length > 0) await tx.delete(s.shares).where(and(eq(s.shares.userId, userId), inArray(s.shares.id, drops)));
  if (inserts.length > 0) await tx.insert(s.shares).values(inserts);
}

/**
 * Who made each pair `steps` leave: you, or Tab. Worked out change by change,
 * in order, from the pairs stored before: a pair a change only moves to a row's
 * next version (carryOver moves the hidden row, the counted one, or both), or
 * turns around (`turnPair`, the same two rows swapped), keeps who made it, so a pair you picked never turns into one Tab's rules may take
 * apart later; any other pair is the maker's (`who`). Step by step, so a batch
 * that moves both rows of a pair (two carries in one sync) keeps it too.
 */
export function pairOwners(prior: { hidden: string; counted: string; pairedBy: PairedBy }[], steps: Patch[][], who: Who): Map<string, PairedBy> {
  let live = new Map(prior.map((p) => [p.hidden, { counted: p.counted, by: p.pairedBy }]));
  for (const step of steps) {
    const before = [...live];
    const next = new Map(live);
    for (const p of step) {
      if (p.slot.k !== "pair") continue;
      const hidden = p.slot.rowId;
      next.delete(hidden);
      if (typeof p.after !== "string") continue;
      const counted = p.after;
      // Moved to a row's next version (one side the same), or turned around (the same two rows, swapped: D15).
      const moved = before.find(([h, old]) => h === hidden || old.counted === counted || (h === counted && old.counted === hidden))?.[1];
      next.set(hidden, { counted, by: who === "user" ? "user" : (moved?.by ?? "rule") });
    }
    live = next;
  }
  return new Map([...live].map(([hidden, { by }]) => [hidden, by]));
}

/**
 * Every pair patch at once (a pairing run can make hundreds): the pairs these
 * rows hid go in one delete, then the new ones in one insert, so a pair moving
 * to a row's next version never meets itself on the way.
 */
async function writePairs(ctx: Ctx, patches: Patch[]) {
  const { tx, userId } = ctx;
  if (patches.length === 0) return;
  const hidden = patches.flatMap((p) => (p.slot.k === "pair" ? [p.slot.rowId] : []));
  await tx.delete(s.transferPairs).where(and(eq(s.transferPairs.userId, userId), inArray(s.transferPairs.hiddenTransactionId, hidden)));
  const made = patches.flatMap((p) => {
    if (p.slot.k !== "pair" || typeof p.after !== "string") return [];
    const by = ctx.owners?.get(p.slot.rowId);
    if (!by) throw new Error("persist: a pair with no maker");
    return [{ userId, hiddenTransactionId: p.slot.rowId, countedTransactionId: p.after, pairedBy: by }];
  });
  if (made.length > 0) await tx.insert(s.transferPairs).values(made);
}

async function shareIdOf({ tx, userId }: Ctx, ref: { rowId: string; person: string }): Promise<string> {
  const personId = personCol(ref.person);
  const [found] = await tx
    .select({ id: s.shares.id })
    .from(s.shares)
    .where(and(eq(s.shares.userId, userId), eq(s.shares.transactionId, ref.rowId), personId === null ? isNull(s.shares.personId) : eq(s.shares.personId, personId)));
  if (!found) throw new Error("persist: a settlement points at a share that isn't stored");
  return found.id;
}

type SettlementSlot = Extract<Slot, { k: "settlement" }>;

async function takeOffSettlement(ctx: Ctx, slot: SettlementSlot) {
  const { tx, userId } = ctx;
  if (slot.kind === "onMe") {
    if (!("rowId" in slot.share)) return;
    const shareId = await shareIdOf(ctx, slot.share).catch(() => null);
    if (shareId) await tx.delete(s.onMeMarks).where(and(eq(s.onMeMarks.userId, userId), eq(s.onMeMarks.shareId, shareId)));
    return;
  }
  const target: SQL | undefined =
    "rowId" in slot.share
      ? await shareIdOf(ctx, slot.share).then(
          (id) => eq(s.links.shareId, id),
          () => undefined,
        )
      : eq(s.links.startingBalanceId, slot.share.startingBalanceId);
  if (!target) return;
  const payment = slot.kind === "link" && slot.paymentRowId ? eq(s.links.incomingTransactionId, slot.paymentRowId) : isNull(s.links.incomingTransactionId);
  // A cash piece of a payment another way is its own link; a share marked paid in cash on its own has none.
  const cash = slot.kind === "cash" ? (slot.cashPaymentId ? eq(s.links.cashPaymentId, slot.cashPaymentId) : isNull(s.links.cashPaymentId)) : undefined;
  await tx.delete(s.links).where(and(eq(s.links.userId, userId), payment, target, cash));
}

async function putSettlement(ctx: Ctx, slot: SettlementSlot, value: SettlementValue) {
  const { tx, userId } = ctx;
  const createdAt = new Date(value.at);
  const shareId = "rowId" in slot.share ? await shareIdOf(ctx, slot.share) : null;
  if (slot.kind === "onMe") {
    if (!shareId) throw new Error("persist: on me needs a row's share");
    await tx.insert(s.onMeMarks).values({ userId, shareId, amountCents: value.amount, createdAt });
    return;
  }
  await tx.insert(s.links).values({
    userId,
    incomingTransactionId: slot.kind === "link" ? (slot.paymentRowId ?? null) : null,
    cashPaymentId: slot.kind === "cash" ? (slot.cashPaymentId ?? null) : null,
    shareId,
    startingBalanceId: "startingBalanceId" in slot.share ? slot.share.startingBalanceId : null,
    amountCents: value.amount,
    createdAt,
  });
}

async function writeCategory({ tx, userId }: Ctx, c: Category) {
  const values = { name: c.name, parentId: c.parentId, color: c.color, archived: c.archived, mergedIntoId: c.mergedInto ?? null };
  // The clock's own time, not the transaction's: categories made together (Tab's starting set) keep the order they were made in.
  await tx.insert(s.categories).values({ id: c.id, userId, ...values, createdAt: sql`clock_timestamp()` }).onConflictDoUpdate({ target: s.categories.id, set: values });
}

async function writePerson({ tx, userId }: Ctx, p: TabPerson) {
  const values = { name: p.name, venmoHandle: p.venmoHandle ?? null };
  await tx.insert(s.people).values({ id: p.id, userId, ...values }).onConflictDoUpdate({ target: s.people.id, set: values });
}

async function writeCashPayment({ tx, userId }: Ctx, c: CashPayment) {
  const values = { personId: c.person, paidOn: c.date, how: c.how, note: c.note ?? null };
  await tx.insert(s.cashPayments).values({ id: c.id, userId, ...values }).onConflictDoUpdate({ target: s.cashPayments.id, set: values });
}

async function writeRule({ tx, userId }: Ctx, r: PayeeRule) {
  const values = {
    payeeName: r.payee.name,
    payeeKey: nameKey(r.payee.name),
    payeeVia: r.payee.via,
    payeeDirection: r.payee.direction,
    accountId: r.accountId,
    type: r.type ? fromRowType(r.type) : null,
    setsCategory: r.categoryId !== undefined,
    categoryId: r.categoryId ?? null,
  };
  await tx.insert(s.payeeRules).values({ id: r.id, userId, ...values }).onConflictDoUpdate({ target: s.payeeRules.id, set: values });
}

async function writeStartingBalance({ tx, userId }: Ctx, b: StartingBalance) {
  const values = { personId: b.person, amountCents: b.amount, currency: "USD", asOf: b.date };
  await tx.insert(s.startingBalances).values({ id: b.id, userId, ...values }).onConflictDoUpdate({ target: s.startingBalances.id, set: values });
}

/**
 * A row you added (`addedRow`): rows are never edited, so a new value is a new version and a gone one is marked
 * removed. A version that's stored already (Undo, or undoing an Undo, puts it back) is made current again, exactly
 * as stored; any other is inserted as the next version of its row (same provider id, `version` + 1), with what you
 * entered as its raw JSON. One version of a row is current at a time: the write path takes the old one off in the
 * same change.
 */
async function writeAddedRow({ tx, userId }: Ctx, rowId: string, value: AddedRow | undefined) {
  const own = and(eq(s.transactions.userId, userId), eq(s.transactions.id, rowId), eq(s.transactions.provider, ADDED_PROVIDER));
  if (value === undefined) {
    const gone = await tx.update(s.transactions).set({ removed: true }).where(own).returning({ id: s.transactions.id });
    if (gone.length !== 1) throw new Error("persist: a row you added isn't stored");
    return;
  }
  const [back] = await tx
    .update(s.transactions)
    .set({ removed: false })
    .where(own)
    .returning({ key: s.transactions.providerTransactionId, amount: s.transactions.amountCents, date: s.transactions.authorizedDate, name: s.transactions.merchant, how: sql<string>`${s.transactions.raw}->>'how'` });
  if (back) {
    if (back.key !== value.key || back.amount !== value.amount || back.date !== value.date || back.name !== value.name || back.how !== value.how) {
      throw new Error("persist: a stored version of a row you added differs from what's put back");
    }
    return;
  }
  const raw = { name: value.name, amount_cents: value.amount, date: value.date, how: value.how };
  await tx.insert(s.transactions).values({
    id: rowId,
    userId,
    accountId: null,
    provider: ADDED_PROVIDER,
    providerTransactionId: value.key,
    version: sql`(select coalesce(max(t.version), 0) + 1 from transactions t where t.user_id = ${userId} and t.provider = ${ADDED_PROVIDER} and t.provider_transaction_id = ${value.key})`,
    amountCents: value.amount,
    currency: "USD",
    authorizedDate: value.date,
    postedDate: value.date,
    pending: false,
    merchant: value.name,
    raw,
  });
}

/** Slots that hold a whole thing (category, person, starting balance, payment another way): written before what points at them, removed after. */
const isThing = (p: Patch) => p.slot.k === "category" || p.slot.k === "person" || p.slot.k === "startingBalance" || p.slot.k === "cashPayment";
const removesThing = (p: Patch) => isThing(p) && p.after === undefined;

async function writeOne(ctx: Ctx, p: Patch) {
  const { tx, userId } = ctx;
  const slot = p.slot;
  switch (slot.k) {
    case "addedRow":
      return writeAddedRow(ctx, slot.rowId, p.after as AddedRow | undefined);
    case "labels":
      return writeLabels(ctx, [{ rowId: slot.rowId, value: p.after as Labels | undefined }]);
    case "reviewed":
      await ensureLabelsRow(ctx, slot.rowId);
      return tx.update(s.labels).set({ reviewed: p.after === true, updatedAt: new Date() }).where(labelsRow(ctx, slot.rowId));
    case "note":
      await ensureLabelsRow(ctx, slot.rowId);
      return tx.update(s.labels).set({ note: (p.after as string | undefined) ?? null, updatedAt: new Date() }).where(labelsRow(ctx, slot.rowId));
    case "loose":
      await ensureLabelsRow(ctx, slot.rowId);
      return tx.update(s.labels).set({ loose: (p.after as Loose[] | undefined) ?? null, updatedAt: new Date() }).where(labelsRow(ctx, slot.rowId));
    case "apart":
      await ensureLabelsRow(ctx, slot.rowId);
      return tx.update(s.labels).set({ apart: (p.after as string[] | undefined) ?? null, updatedAt: new Date() }).where(labelsRow(ctx, slot.rowId));
    case "pairKept":
      await ensureLabelsRow(ctx, slot.rowId);
      return tx.update(s.labels).set({ pairKept: (p.after as PairKept | undefined) ?? null, updatedAt: new Date() }).where(labelsRow(ctx, slot.rowId));
    case "landed":
      return writeLanded(ctx, [p]);
    case "pair":
      return writePairs(ctx, [p]);
    case "bankMap":
      if (p.after === undefined) {
        return tx.delete(s.bankCategoryMappings).where(and(eq(s.bankCategoryMappings.userId, userId), eq(s.bankCategoryMappings.bankCategory, slot.name)));
      }
      return tx
        .insert(s.bankCategoryMappings)
        .values({ userId, bankCategory: slot.name, categoryId: p.after as string | null })
        .onConflictDoUpdate({ target: [s.bankCategoryMappings.userId, s.bankCategoryMappings.bankCategory], set: { categoryId: p.after as string | null } });
    case "category":
      if (p.after === undefined) return tx.delete(s.categories).where(and(eq(s.categories.userId, userId), eq(s.categories.id, slot.id)));
      return writeCategory(ctx, p.after as Category);
    case "person":
      if (p.after === undefined) return tx.delete(s.people).where(and(eq(s.people.userId, userId), eq(s.people.id, slot.id)));
      return writePerson(ctx, p.after as TabPerson);
    case "senderName": {
      if (p.after === undefined) return tx.delete(s.personNames).where(and(eq(s.personNames.userId, userId), eq(s.personNames.nameKey, slot.key)));
      const n = p.after as SenderName;
      // One person per name: the same name moved to someone else is the same row, pointed at them.
      const values = { personId: n.person, name: n.name };
      return tx
        .insert(s.personNames)
        .values({ userId, nameKey: slot.key, ...values })
        .onConflictDoUpdate({ target: [s.personNames.userId, s.personNames.nameKey], set: values });
    }
    case "startingBalance":
      if (p.after === undefined) return tx.delete(s.startingBalances).where(and(eq(s.startingBalances.userId, userId), eq(s.startingBalances.id, slot.id)));
      return writeStartingBalance(ctx, p.after as StartingBalance);
    case "cashPayment":
      if (p.after === undefined) return tx.delete(s.cashPayments).where(and(eq(s.cashPayments.userId, userId), eq(s.cashPayments.id, slot.id)));
      return writeCashPayment(ctx, p.after as CashPayment);
    case "rule":
      if (p.after === undefined) return tx.delete(s.payeeRules).where(and(eq(s.payeeRules.userId, userId), eq(s.payeeRules.id, slot.id)));
      return writeRule(ctx, p.after as PayeeRule);
    case "settlement":
      if (p.after !== undefined) return putSettlement(ctx, slot, p.after as SettlementValue);
      return;
  }
}

/**
 * Writes `patches` (a change's, or a batch's net patches). `steps`: each
 * change's own patches, in order, when a batch wrote several; they say who
 * made each pair (`pairOwners`).
 */
export async function persist(tx: UserTx, userId: string, who: Who, patches: Patch[], steps: Patch[][] = [patches]) {
  const pairIds = steps.flat().flatMap((p) => (p.slot.k === "pair" ? [p.slot.rowId, ...[p.before, p.after].filter((v): v is string => typeof v === "string")] : []));
  const prior = pairIds.length
    ? await tx
        .select({ hidden: s.transferPairs.hiddenTransactionId, counted: s.transferPairs.countedTransactionId, pairedBy: s.transferPairs.pairedBy })
        .from(s.transferPairs)
        .where(and(eq(s.transferPairs.userId, userId), or(inArray(s.transferPairs.hiddenTransactionId, pairIds), inArray(s.transferPairs.countedTransactionId, pairIds))))
    : [];
  const ctx: Ctx = { tx, userId, who, owners: pairOwners(prior, steps, who) };
  const settlements = patches.filter((p) => p.slot.k === "settlement");
  const addedRows = patches.filter((p) => p.slot.k === "addedRow");
  const things = patches.filter(isThing);
  const rest = patches.filter((p) => p.slot.k !== "settlement" && p.slot.k !== "addedRow" && !things.includes(p));
  for (const p of settlements) if (p.before !== undefined) await takeOffSettlement(ctx, p.slot as SettlementSlot);
  // Rows you added before anything on them (their labels, shares and links point at them).
  for (const p of addedRows) await writeOne(ctx, p);
  for (const p of things) if (!removesThing(p)) await writeOne(ctx, p);
  await writeLabels(
    ctx,
    rest.flatMap((p) => (p.slot.k === "labels" ? [{ rowId: p.slot.rowId, value: p.after as Labels | undefined }] : [])),
  );
  await writePairs(ctx, rest.filter((p) => p.slot.k === "pair"));
  await writeLanded(ctx, rest.filter((p) => p.slot.k === "landed"));
  await writePairedOver(ctx, rest.filter((p) => p.slot.k === "pairedOver"));
  for (const p of rest) if (p.slot.k !== "labels" && p.slot.k !== "pair" && p.slot.k !== "landed" && p.slot.k !== "pairedOver") await writeOne(ctx, p);
  for (const p of settlements) await writeOne(ctx, p);
  // Removed last, children first: a category under another goes before its parent (undoing Tab's starting categories removes both).
  const removed = things.filter(removesThing);
  // What points at a person (a starting balance, a payment another way) goes before them.
  const rank = (p: Patch) => (p.slot.k === "category" ? ((p.before as Category | undefined)?.parentId ? 0 : 1) : p.slot.k === "person" ? 1 : 0);
  for (const p of [...removed].sort((a, b) => rank(a) - rank(b))) await writeOne(ctx, p);
}
