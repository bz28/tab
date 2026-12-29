import "server-only";
import type { UserTx } from "@tab/db";

import { changeIn } from "@/lib/server/labels/write-path";
import { log } from "./log";

/**
 * Moves your labels (type, category, shares, links, note, review mark) from one
 * row to the row that replaces it: a pending row to its posted row (E2, E3,
 * E5), or an old version to the bank's new version (E7). Runs inside the
 * sync's transaction, as the user.
 */
export type CarryLabels = (tx: UserTx, move: { userId: string; fromRowId: string; toRowId: string; who?: "sync" | "user" }) => Promise<boolean>;

/**
 * Through the one write path, as "sync" (or "user" when you picked the row,
 * E4), with the ledger's carryOver: checked, and written to history so it can
 * be undone. A refusal (say the posted row already has labels of its own) moves
 * nothing and leaves both rows for you.
 */
export const carryLabels: CarryLabels = async (tx, { userId, fromRowId, toRowId, who = "sync" }) => {
  const result = await changeIn(tx, userId, who, { kind: "carryOver", fromRowId, toRowId });
  if (!result.ok) log("sync.carry_refused", { from: fromRowId, to: toRowId });
  return result.ok;
};
