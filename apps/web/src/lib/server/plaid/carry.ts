import "server-only";
import type { UserTx } from "@tab/db";
import { type SQLWrapper, sql } from "drizzle-orm";

import { carryDrafts } from "@/lib/server/labels/drafts";
import { changesIn } from "@/lib/server/labels/write-path";
import { log } from "./log";

/**
 * Whether anything you decided mentions row `id`: its label, shares or note,
 * the category a remap kept it in (`landed`),
 * links from it, a refund of it, a transfer pair it's in, or rows kept apart
 * from it (kept on both rows, so its own labels row says so). A labels row the
 * write path emptied (labels that moved away leave it, all nulls) doesn't count.
 * Only then is there anything to carry (the write path's carryOver would find
 * nothing else).
 */
export const labeled = (id: SQLWrapper | string) => sql`(exists (select 1 from labels l where l.transaction_id = ${id}
    and (l.type is not null or l.category_id is not null or l.note is not null or l.reviewed or l.loose is not null or l.apart is not null or l.landed_kept))
  or exists (select 1 from labels r where r.refund_of_transaction_id = ${id})
  or exists (select 1 from shares sh where sh.transaction_id = ${id})
  or exists (select 1 from links k where k.incoming_transaction_id = ${id})
  or exists (select 1 from transfer_pairs tp where tp.counted_transaction_id = ${id} or tp.hidden_transaction_id = ${id}))`;

/**
 * Moves your labels (type, category, shares, links, note, review mark) from
 * each row to the row that replaces it: a pending row to its posted row (E2,
 * E3, E5), or an old version to the bank's new version (E7). In the sync's
 * transaction, as the user, through the one write path in one batch (a
 * `carryOver` per move, as `sync`; a row you pick, E4, goes through
 * `pickPending` as you): checked, in history and undoable, and the state is
 * loaded once however many rows move. Only rows with something on them move
 * (one query finds which), and a move from a row an earlier move filled (a row
 * the bank changed twice in one sync) goes too. A refusal (say the posted row
 * already has labels of its own) moves nothing and leaves both rows for you.
 * Returns how many moved.
 */
export async function carryLabels(tx: UserTx, userId: string, moves: { fromRowId: string; toRowId: string }[]): Promise<number> {
  if (moves.length === 0) return 0;
  // A To review draft follows its row exactly as labels do (it isn't a label: it writes no history).
  await carryDrafts(tx, userId, moves);
  const ids = [...new Set(moves.map((m) => m.fromRowId))];
  const found = await tx.execute<{ id: string }>(sql`select moved.row_id::text as id from unnest(array[${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  )}]) as moved(row_id) where ${labeled(sql`moved.row_id`)}`);
  const hasLabels = new Set(found.map((r) => r.id));
  const carried = moves.filter((m) => {
    if (!hasLabels.has(m.fromRowId)) return false;
    hasLabels.add(m.toRowId);
    return true;
  });
  const { entries, refused } = await changesIn(
    tx,
    userId,
    "sync",
    carried.map((m) => ({ kind: "carryOver" as const, ...m })),
  );
  for (const { change } of refused) if (change.kind === "carryOver") log("sync.carry_refused", { from: change.fromRowId, to: change.toRowId });
  return entries.length;
}
