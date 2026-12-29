import "server-only";
import type { UserTx } from "@tab/db";

/**
 * Moves your labels (type, category, shares, links) from one row to the row
 * that replaces it: a pending row to its posted row (E2, E3, E5), or an old
 * version to the bank's new version (E7). Runs inside the sync's transaction,
 * as the user.
 */
export type CarryLabels = (tx: UserTx, move: { userId: string; fromRowId: string; toRowId: string }) => Promise<void>;

/**
 * TODO(PR 4): call the one write path here, as actor "sync", with
 * packages/ledger's carryOver, so the move is checked and written to history.
 * Until PR 4 (labels saved for real) merges there is no write path to call and
 * nothing to carry through, so this does nothing; the sync already decides
 * every move (which rows, in which order) and its tests check those decisions.
 */
export const carryLabels: CarryLabels = async () => {};
