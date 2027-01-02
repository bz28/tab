import "server-only";
import { schema as s, type UserTx } from "@tab/db";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { changeIn, type ChangeResult } from "@/lib/server/labels/write-path";

import { matchPending } from "./pending-match";
import { labeled } from "./carry";
import { matchColumns, matchRows, strandedPending } from "./sync";

/**
 * What the sync leaves for you to decide, worked out from the rows each time
 * (never stored, so it can't go stale). Read as the signed-in user.
 */

/**
 * Posted rows that two or more swapped-out pending rows could be (E4): you pick which one's labels move. And a posted
 * row the bank names as a pending row that still holds its labels, with none of its own (the sync's carry to it was
 * refused): it asks about that one row at once (D15). Undoing Tab's carry keeps the two rows apart (`undoEntry`), so a
 * posted row you undid a carry to has labels of its own and isn't asked again.
 */
export async function pendingToPick(tx: UserTx): Promise<{ postedRowId: string; pendingRowIds: string[] }[]> {
  // readTab asks on every read, so the cheap, almost always empty side goes first: dropped pending rows still holding labels.
  const pool = await strandedPending(tx);
  if (pool.length === 0) return [];
  const unlabeledPosted = await tx
    .select({ ...matchColumns, pendingTransactionId: s.transactions.pendingTransactionId })
    .from(s.transactions)
    .where(
      and(
        inArray(s.transactions.accountId, [...new Set(pool.flatMap((r) => (r.accountId ? [r.accountId] : [])))]),
        eq(s.transactions.pending, false),
        eq(s.transactions.removed, false),
        isNull(s.transactions.supersededById),
        isNotNull(s.transactions.amountCents),
        sql`not ${labeled(s.transactions.id)}`,
      ),
    );
  const { ask } = matchPending(matchRows(pool), matchRows(unlabeledPosted.filter((p) => !p.pendingTransactionId)));
  const byProviderId = new Map(pool.map((r) => [r.providerTransactionId, r.id]));
  for (const p of unlabeledPosted) {
    const named = p.pendingTransactionId ? byProviderId.get(p.pendingTransactionId) : undefined;
    if (named) ask.set(p.id, [named]);
  }
  return [...ask].map(([postedRowId, pendingRowIds]) => ({ postedRowId, pendingRowIds }));
}

/**
 * You picked which pending row a posted row replaced (E4): its labels move there, through the write path, as you
 * (history, Undo). Refused unless it's one of the rows the question offers.
 */
export async function pickPending(tx: UserTx, userId: string, choice: { postedRowId: string; pendingRowId: string }): Promise<ChangeResult> {
  const open = await pendingToPick(tx);
  const question = open.find((q) => q.postedRowId === choice.postedRowId);
  if (!question?.pendingRowIds.includes(choice.pendingRowId)) return { ok: false, error: "That isn't one of the rows to pick from" };
  return changeIn(tx, userId, "user", { kind: "carryOver", fromRowId: choice.pendingRowId, toRowId: choice.postedRowId });
}

/**
 * Old versions of rows that still hold your labels: the bank changed a row and
 * the write path couldn't move your labels to the new version (say the new
 * amount no longer fits a refund). They count nowhere now, so the Accounts
 * screen names them for you to label the new version again.
 */
export function labelsLeftBehind(tx: UserTx) {
  return tx
    .select({ accountId: s.transactions.accountId, merchant: s.transactions.merchant, day: s.transactions.postedDate })
    .from(s.transactions)
    .where(and(isNotNull(s.transactions.supersededById), labeled(s.transactions.id)))
    .orderBy(s.transactions.postedDate);
}
