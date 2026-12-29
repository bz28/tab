import "server-only";

import { schema as s, withUser } from "@tab/db";
import { ME } from "@tab/ledger";
import { and, eq } from "drizzle-orm";

import { openShares, personSheet, peopleList, rowSheet, shareSheet } from "@/lib/labels/sheets";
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

export async function linkScreen(rowId: string) {
  const s = await state();
  const sheet = rowSheet(s, rowId);
  return sheet ? { sheet, owing: openShares(s) } : null;
}

export async function shareScreen(rowId: string, personId: string) {
  return shareSheet(await state(), rowId, personId);
}

/** A person's card, and their Venmo username when you saved one (for "Request $X on Venmo"). */
export async function personScreen(personId: string) {
  const user = await requireUser();
  const db = ownerDb();
  const sheet = personSheet(await readState(db, user.id), personId);
  // Only someone of yours (found above) is looked up, as you: row-level security backs the user check.
  if (!sheet) return null;
  const [row] = await withUser(db, user.id, (tx) =>
    tx.select({ handle: s.people.venmoHandle }).from(s.people).where(and(eq(s.people.userId, user.id), eq(s.people.id, personId))),
  );
  return { ...sheet, venmoHandle: row?.handle ?? null };
}

export async function peopleScreen() {
  const s = await state();
  return peopleList(s);
}
