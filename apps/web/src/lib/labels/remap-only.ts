import type { RowId } from "@tab/ledger";

/** The changes that, before they stopped, wrote labels on rows you never labeled: a remap, an archive and a merge. */
export const REMAP_KINDS: ReadonlySet<string> = new Set(["mapBankCategory", "archiveCategory", "mergeCategory"]);

/** One history entry, as `remapOnly` reads it: its kind, what it undid, and each row whose labels it touched. */
export interface LabelsEvent {
  id: string;
  /** The change's kind (`label_events.entity`): "split", "mapBankCategory", "carryOver", "undo"… */
  kind: string;
  /** On an undo: the entry it put back. */
  undoes?: string | null;
  /** Each row whose labels it touched: whether the row had labels before it, and has them after. */
  rows: { rowId: RowId; had: boolean; has: boolean }[];
}

/**
 * Rows whose labels, as your history tells it, no one but a remap set: a remap, an archive or a merge wrote them (or
 * moved them), and nothing else since (a split, a new type, a category you picked, a pair) touched them. Read oldest
 * first. An undo puts back whose the labels were before the entry it undid, except an undo of Tab putting them back
 * as is (`backToAsIs`): that's you keeping them, so they're yours. Moving labels to a row's next version
 * (`carryOver`) keeps whose they were. Anything else that writes labels makes them yours. A row with no history of
 * its labels is never in it: without history, Tab can't tell, so they stay.
 */
export function remapOnly(events: readonly LabelsEvent[]): Set<RowId> {
  // Row → whether its labels are yours (or someone else's on purpose): true, or a remap's only: false.
  const yours = new Map<RowId, boolean>();
  // Each entry's "yours" for its rows just before it, so an undo of it can put that back.
  const before = new Map<string, Map<RowId, boolean>>();
  // Entries that put a remap's labels back as is (`backToAsIs`): undoing one is you keeping those labels.
  const putBack = new Set<string>();
  for (const e of events) {
    // Labels from before any entry Tab has (none should be) are taken as yours: Tab can't tell whose they are.
    const prior = new Map(e.rows.map((r) => [r.rowId, yours.get(r.rowId) ?? r.had]));
    before.set(e.id, prior);
    const undone = e.kind === "undo" && e.undoes ? before.get(e.undoes) : undefined;
    if (e.kind === "backToAsIs") putBack.add(e.id);
    if (e.kind === "undo" && e.undoes && putBack.has(e.undoes)) {
      // You undid Tab putting them back as is: they're yours now, and never put back again.
      for (const r of e.rows) yours.set(r.rowId, r.has);
    } else if (e.kind === "undo") {
      // What it undid isn't known (it touched no labels of its own): the labels it puts back are yours.
      for (const r of e.rows) yours.set(r.rowId, r.has && (undone ? (undone.get(r.rowId) ?? false) : true));
    } else if (REMAP_KINDS.has(e.kind)) {
      for (const r of e.rows) yours.set(r.rowId, r.has && (prior.get(r.rowId) ?? false));
    } else if (e.kind === "carryOver") {
      const from = e.rows.filter((r) => r.had && !r.has);
      const carried = from.some((r) => prior.get(r.rowId) === true);
      for (const r of e.rows) yours.set(r.rowId, r.has && (r.had ? (prior.get(r.rowId) ?? false) : carried));
    } else {
      for (const r of e.rows) yours.set(r.rowId, r.has);
    }
  }
  return new Set([...yours].filter(([, mine]) => !mine).map(([rowId]) => rowId));
}
