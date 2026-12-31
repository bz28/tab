import "server-only";

import { schema as s, withUser } from "@tab/db";
import { findRow, ME, senderOf } from "@tab/ledger";
import { and, eq } from "drizzle-orm";

import { moneyInRows, openBalances, pairChoices, personSheet, peopleList, purchasesFor, refundChoices, rowSheet, shareSheet } from "@/lib/labels/sheets";
import { ownerDb } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

import { readState } from "./read";

/**
 * What the Split, Link, share and People screens read, as the signed-in user
 * (their rows only, so another user's id is simply "not here"). Every number
 * comes from the ledger, here on the server.
 */
async function state() {
  const user = await requireUser();
  return readState(ownerDb(), user.id);
}

const others = (s: Awaited<ReturnType<typeof state>>) => s.ledger.people.filter((p) => p.id !== ME).map((p) => ({ id: p.id, name: p.name }));

export async function splitScreen(rowId: string) {
  const s = await state();
  const sheet = rowSheet(s, rowId);
  return sheet ? { sheet, people: others(s) } : null;
}

/**
 * The Link sheet: the payment, who it's from (the person named exactly on it, else the name the row gives),
 * and every purchase it could have paid for. Whatever screen opened it, it's the same: nothing is picked for
 * anyone until you tap, and no screen can name someone else as the sender.
 */
export async function linkScreen(rowId: string) {
  const s = await state();
  const sheet = rowSheet(s, rowId);
  const row = findRow(s.ledger, rowId);
  if (!sheet || !row) return null;
  const sender = senderOf(s.ledger, row);
  const named = row.party ?? row.name;
  const from = sender ? (s.ledger.people.find((p) => p.id === sender)?.name ?? named) : named;
  return { sheet, from, purchases: purchasesFor(s), balances: openBalances(s), people: others(s) };
}

export async function shareScreen(rowId: string, personId: string) {
  return shareSheet(await state(), rowId, personId);
}

/** A person's card, and their Venmo username when you saved one (for "Request $X on Venmo"). */
export async function personScreen(personId: string) {
  const user = await requireUser();
  const db = ownerDb();
  const state = await readState(db, user.id);
  const sheet = personSheet(state, personId);
  // Only someone of yours (found above) is looked up, as you: row-level security backs the user check.
  if (!sheet) return null;
  const [row] = await withUser(db, user.id, (tx) =>
    tx.select({ handle: s.people.venmoHandle }).from(s.people).where(and(eq(s.people.userId, user.id), eq(s.people.id, personId))),
  );
  return { ...sheet, venmoHandle: row?.handle ?? null, moneyIn: moneyInRows(state), startDate: state.startDate };
}

export async function peopleScreen() {
  const s = await state();
  return { ...peopleList(s), startDate: s.startDate };
}

/** "Refund of which charge?" for money in. */
export async function refundScreen(rowId: string) {
  return refundChoices(await state(), rowId);
}

/** "Same money as which row?" for a row that isn't paired. */
export async function pairScreen(rowId: string) {
  return pairChoices(await state(), rowId);
}
