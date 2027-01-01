import "server-only";

import { findRow, ME, senderMatch } from "@tab/ledger";

import { purchasesFor, refundChoices } from "@/lib/labels/lists";
import { moneyInFor, openBalances, pairChoices, personSheet, peopleList, rowSheet, shareSheet, splitSheetFor, waitingFrom } from "@/lib/labels/sheets";
import { ownerDb } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

import { readState, readTab } from "./read";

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
  // The card's To review, so the Split sheet's faces weigh past visits exactly as the card does.
  const user = await requireUser();
  const tab = await readTab(ownerDb(), user.id);
  return splitSheetFor(tab.state, rowId, tab.toReview);
}

/**
 * The Link sheet: the payment, who sent it as the row names them and who Tab knows them to be (a name you told it
 * they go by, or their own: `senderMatch`), and every purchase it could have paid for. Whatever screen opened it, it's the same: nothing is picked for
 * anyone until you tap, and no screen can name someone else as the sender.
 */
export async function linkScreen(rowId: string) {
  const s = await state();
  const sheet = rowSheet(s, rowId);
  const row = findRow(s.ledger, rowId);
  if (!sheet || !row) return null;
  return { sheet, sentAs: row.party ?? row.name, isName: !!row.party, match: senderMatch(s.ledger, row), balances: openBalances(s), people: others(s), purchases: purchasesFor(s) };
}

export async function shareScreen(rowId: string, personId: string) {
  return shareSheet(await state(), rowId, personId);
}

/** A person's card, their money in that's waiting to link, and their Venmo username when you saved one (for "Request $X on Venmo"). */
export async function personScreen(personId: string) {
  const user = await requireUser();
  const db = ownerDb();
  const state = await readState(db, user.id);
  const sheet = personSheet(state, personId);
  if (!sheet) return null;
  const venmoHandle = state.ledger.people.find((p) => p.id === personId)?.venmoHandle ?? null;
  return { ...sheet, venmoHandle, moneyIn: moneyInFor(state, personId), waiting: waitingFrom(state, personId), startDate: state.startDate };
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
