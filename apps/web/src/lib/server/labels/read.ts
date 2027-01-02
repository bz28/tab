import "server-only";

import { withUser, type Db } from "@tab/db";
import {
  asIsType,
  byRule,
  changedByYou,
  canPayBack,
  effectiveLabels,
  indexLedger,
  leftOnPayment,
  NEW_YORK,
  owedToYou,
  personCard,
  totals,
  withMoneyLeft,
  type Cents,
  type Instant,
  type Labels,
  type LocalDate,
  type PersonCard,
  type Totals,
} from "@tab/ledger";

import { askedPicks, countsTwice, pairChecks, type PairCheck } from "@/lib/labels/pair-check";
import { ruleOn, type RuleOn } from "@/lib/labels/rules";
import type { Loose, SourceRow, TabState } from "@/lib/labels/state";

import { calendarNow } from "@/lib/server/clock";
import { pendingToPick } from "@/lib/server/plaid/questions";

import type { DraftView } from "@/lib/labels/drafts";

import { draftViews, loadDrafts } from "./drafts";
import { loadState } from "./load";

/** One row as the screens show it: the bank's row, its labels (or "as is"), and what's on it. */
export interface RowView {
  row: SourceRow;
  labels: Labels;
  /** You never labeled it (`changedByYou`): it counts "as is" (just you, the bank's category), or as a rule answers it. */
  asIs: boolean;
  /** The payee rule that answers it ("by rule"): the rule, and what it made it. None where you changed it yourself, or no rule does. */
  rule: RuleOn | null;
  reviewed: boolean;
  toReview: boolean;
  note: string | null;
  /** The other row of its transfer pair (the same money in two places). */
  pairedWith: string | null;
  /** Two or more rows could be the same money as this one: pick one (`pickTie`), or neither. */
  tie: string[] | null;
  /** It counts here and on another row until you answer a question about them (a tie, or a pending pick: `countsTwice`): marked, never silent. */
  countsTwice: boolean;
  /** A posted row that two or more pending rows the bank dropped could have become (E4): pick which (`pickPending`). */
  pendingPick: string[] | null;
  /**
   * A question about the row's pair (`pairChecks`): on its hidden row when the two came to differ in amount (D14); on the
   * side still here when the pending side you paired it with never went through (D15). Either asks "Still the same money?".
   */
  pairCheck: PairCheck | null;
  /** On money in: the part not linked to any share ("$X left"). */
  left: Cents | null;
  /** Money in that can pay shares back (`canPayBack`): the Link sheet opens on it, unless it's paired. */
  canPayBack: boolean;
  /** What came loose from it and waits for you. */
  loose: Loose[];
}

/**
 * Your whole state as the server reads it, with every row as the screens show it and every total: what each screen's
 * view is worked out from (`lib/server/screens`), on the server. Never sent to the browser as it is (`TabView` is).
 */
export interface TabRead {
  state: TabState;
  rows: RowView[];
  /** The range's totals (by purchase day in New York time). */
  totals: Totals;
  /** Today's balance, all time. */
  owedToYou: { total: Cents; byPerson: Record<string, Cents> };
  personCards: PersonCard[];
  moneyLeft: { rowId: string; left: Cents }[];
  toReview: string[];
  /** A row from your start date on with more than one possible match for the same money: row → its matches. You pick (`pickTie`), never guessed. (A row from before Tab keeps its tie on its own `RowView.tie`.) */
  ties: Record<string, string[]>;
  /** A posted row → the dropped pending rows it could have replaced, each holding your labels (E4). You pick which, never guessed. */
  pendingPicks: Record<string, string[]>;
  /** Each friend's Venmo username you saved (person → username), for Home's Remind. Only friends with one. */
  venmoHandles: Record<string, string>;
  /** To review's drafts, with whether each still stands. Read only by To review and its counts: nothing that counts reads them. */
  drafts: DraftView[];
}

/**
 * To review: new rows you haven't checked, and any row with a tie to pick. Not rows a payee rule answers (unless something
 * else still waits on them there: money left to link, a tie), not rows from before Tab (ties
 * included), not rows the bank dropped, not transfers that paired up (the hidden side, or a side that's a
 * transfer itself), and not untouched money the bank's words place for good (a card payment, a paycheck, a
 * merchant's refund, a loan credit: `asIsType`).
 */
export function needsReview(
  state: TabState,
  pendingPicks: Record<string, string[]>,
  row: SourceRow,
  checks: Record<string, PairCheck>,
  moneyLeft: ReadonlySet<string>,
): boolean {
  if (row.beforeTab || row.removed) return false;
  // A tie, a pending row to pick, or a pair whose amounts came to differ waits for you, whatever marked the row reviewed.
  if (state.ties[row.id] || pendingPicks[row.id] || checks[row.id]) return true;
  // So does money in with some of it still unsorted (`withMoneyLeft`, the one definition of "$X left"): it stays until
  // it's all linked or the rest is kept as income, so what someone sent never sits uncounted out of sight.
  if (moneyLeft.has(row.id)) return true;
  if (state.reviewed[row.id]) return false;
  if (state.pairs[row.id]) return false;
  // A payment your rule answers was answered by you, once, for every payment like it.
  if (byRule(state.ledger, row)) return false;
  // Money that can't be someone paying you back keeps what the bank says it is (a card payment, a paycheck, a merchant's
  // refund): nothing to ask while it still counts as that, written down or not. Spending and paybacks wait for you.
  const asIs = asIsType(row);
  if (asIs !== "Spending" && asIs !== "Payback" && effectiveLabels(state.ledger, row).type === asIs) return false;
  const counted = Object.values(state.pairs).includes(row.id);
  return !(counted && effectiveLabels(state.ledger, row).type === "Transfer");
}

/** Your state as it's saved (your rows only): what the Split, Link and People screens read their sheets from. */
export async function readState(db: Db, userId: string): Promise<TabState> {
  return withUser(db, userId, (tx) => loadState(tx, userId));
}

/** Your whole state, read as you: rows with labels, and every total computed by the ledger (never stored). Server only. */
export async function readTab(db: Db, userId: string, range: { from?: LocalDate; to?: LocalDate; now?: Instant } = {}): Promise<TabRead> {
  const [loaded, picks, stored] = await withUser(db, userId, async (tx) => [await loadState(tx, userId), await pendingToPick(tx), await loadDrafts(tx, userId)] as const);
  // Questions about rows from before Tab are never asked: a tie there stays unpaired, on its row only (G10).
  const recent = new Set(loaded.ledger.rows.filter((r) => !r.beforeTab).map((r) => r.id));
  const pendingPicks = askedPicks(loaded, picks);
  // The account a Venmo row names is the provider's own words: pairing reads it on the server, and it never goes to the browser.
  const state: TabState = { ...loaded, ledger: { ...loaded.ledger, rows: loaded.ledger.rows.map(({ namedAccount: _, ...row }) => row) } };
  const ledger = state.ledger;
  const hidden = new Map(Object.entries(state.pairs).map(([h, c]) => [c, h]));
  // One index for every row's "$X left": a lookup per row by scanning would read every row for each.
  const at = indexLedger(ledger);
  // How long a dropped pending side has waited is read on Tab's calendar (screen tests pin it), like every "today".
  // The week's card waits while the pending pick asks what a dropped row became; both count, marked, until you pick.
  const checks = pairChecks(state, range.now ?? calendarNow().toISOString(), pendingPicks);
  const twice = countsTwice(state, pendingPicks);
  const moneyLeft = withMoneyLeft(ledger);
  const leftOn = new Set(moneyLeft.map((m) => m.rowId));
  const rows = ledger.rows.map(
    (row): RowView => ({
      row,
      labels: effectiveLabels(ledger, row),
      asIs: !changedByYou(ledger, row),
      rule: ruleOn(state, row),
      reviewed: !!state.reviewed[row.id],
      toReview: needsReview(state, pendingPicks, row, checks, leftOn),
      note: state.notes[row.id] ?? null,
      pairedWith: state.pairs[row.id] ?? hidden.get(row.id) ?? null,
      tie: state.ties[row.id] ?? null,
      pendingPick: pendingPicks[row.id] ?? null,
      countsTwice: twice.has(row.id),
      pairCheck: checks[row.id] ?? null,
      left: row.amount > 0 ? leftOnPayment(ledger, row.id, at) : null,
      canPayBack: canPayBack(ledger, row),
      loose: state.loose[row.id] ?? [],
    }),
  );
  return {
    state,
    rows,
    totals: totals(ledger, { ...range, tz: NEW_YORK }),
    owedToYou: owedToYou(ledger),
    personCards: ledger.people.map((p) => personCard(ledger, p.id, at)),
    moneyLeft,
    toReview: rows.filter((r) => r.toReview).map((r) => r.row.id),
    ties: Object.fromEntries(Object.entries(state.ties).filter(([id]) => recent.has(id))),
    pendingPicks,
    venmoHandles: Object.fromEntries(ledger.people.flatMap((p) => (p.venmoHandle ? [[p.id, p.venmoHandle]] : []))),
    drafts: draftViews(loaded, Object.fromEntries(picks.map((q) => [q.postedRowId, q.pendingRowIds])), stored),
  };
}
