import "server-only";

import { findRow, owedToYou, senderMatch } from "@tab/ledger";

import { purchasesFor, refundChoices } from "@/lib/labels/lists";
import { rulePreview } from "@/lib/labels/rules";
import { moneyInFor, openBalances, pairChoices, peopleInSplitOrder, personSheet, peopleList, rowSheet, shareSheet, splitSheetFor, waitingFrom } from "@/lib/labels/sheets";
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

export async function splitScreen(rowId: string) {
  return splitSheetFor(await state(), rowId);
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
  return { sheet, sentAs: row.party ?? row.name, isName: !!row.party, match: senderMatch(s.ledger, row), balances: openBalances(s), people: peopleInSplitOrder(s), purchases: purchasesFor(s), owed: owedToYou(s.ledger).byPerson };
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

/** A rule's preview (screen 2), as the signed-in user: every payment it changes, and the ones you changed yourself. */
export async function ruleScreen(change: Parameters<typeof rulePreview>[1]) {
  return rulePreview(await state(), change);
}
