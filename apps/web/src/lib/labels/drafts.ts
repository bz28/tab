/**
 * To review's drafts, as pure functions. A card's answer is a draft until you
 * confirm it: drafts are not labels (rule 2 stays exactly as it is), so
 * nothing that counts reads them. Confirm sends the drafts you keep through
 * the one write path as one batch (`applyUnits`), a unit and one history
 * entry per card. A draft is checked against the row as you drafted it
 * (`rowVersion`) and never adjusted on its own: a row that changed underneath
 * asks you to look again, and one that's gone (paired, dropped) drops it.
 */
import { byRule, effectiveLabels, findRow, payeeWords, NEW_YORK, owedToYou, purchaseDate, totals, type Cents, type CategoryId, type LocalDate, type RowId } from "@tab/ledger";
import { z } from "zod";

import { plan, type Change, type ChangeKind, type PlanContext } from "./changes";
import { pairQuestions } from "./pair-check";
import { parseChange } from "./schema";
import type { TabState } from "./state";
import { money } from "./words";

/** A card's answer: the change its main choice makes (none when you only set the category), and the category when you set one. */
export interface Draft {
  answer: Change | null;
  /** Set only when you chose it on the card; `null` is "No category". */
  categoryId?: CategoryId | null;
}

/** A draft as stored: for this row, as the row was when you drafted it. */
export interface StoredDraft {
  rowId: RowId;
  draft: Draft;
  rowVersion: string;
  draftedAmount: Cents;
}

/** Ready to confirm; changed underneath, so look again (it waits out of Confirm until you press Next on it again); or gone with its row. */
export type DraftStatus = "ready" | "look" | "dropped";

/** The row as the screen showed it when you answered: what you'd decided about it (`rowVersion`) and its amount. */
export interface Seen {
  version: string;
  amount: Cents;
}

/** A draft as the screens see it. */
export interface DraftView {
  rowId: RowId;
  draft: Draft;
  /** The row as you answered it: putting this draft back (Discard's Undo) keeps it, so a changed row still asks you to look again. */
  seen: Seen;
  status: DraftStatus;
  /** Why it needs another look, or why it was dropped, in words. */
  why: string | null;
}

/** The answers a card can give, each about its own row. */
const ANSWERS: ReadonlySet<ChangeKind> = new Set<ChangeKind>([
  "review",
  "justMe",
  "splitEven",
  "splitCustom",
  "notMine",
  "setType",
  "link",
  "notPayback",
  "paidBackFor",
  // Money in with some left: keep the rest as income (the Link sheet's and Activity's "Keep it as income").
  "setRestIsIncome",
  "refund",
  "pickTie",
  "carryOver",
  // A pair Tab asks about (`pairChecks`: its amounts differ, or its pending side never went through): Keep paired, or Not the same money.
  "keepPair",
  "unpair",
]);

/** The row an answer is about. */
export function answerRow(change: Change): RowId | undefined {
  switch (change.kind) {
    case "link":
    case "notPayback":
    case "paidBackFor":
    case "setRestIsIncome":
      return change.paymentRowId;
    case "carryOver":
      return change.toRowId;
    case "keepPair":
    case "unpair":
      // The card it answers: the hidden row, or the pair's counted row when that's where the question sits (D15).
      return change.askedOn ?? change.hiddenRowId;
    default:
      return "rowId" in change ? change.rowId : undefined;
  }
}

const draftShape = z.strictObject({ answer: z.unknown(), categoryId: z.string().min(1).max(64).nullable().optional() });

/** A draft from the browser, checked for shape and that it's about `rowId`; null when it isn't a draft Tab knows. */
export function parseDraft(rowId: RowId, input: unknown): Draft | null {
  const shape = draftShape.safeParse(input);
  if (!shape.success) return null;
  const answer = shape.data.answer === null ? null : parseChange(shape.data.answer);
  if (shape.data.answer !== null && !answer) return null;
  if (answer && (!ANSWERS.has(answer.kind) || answerRow(answer) !== rowId)) return null;
  const hasCategory = shape.data.categoryId !== undefined;
  if (!answer && !hasCategory) return null;
  return { answer, ...(hasCategory ? { categoryId: shape.data.categoryId ?? null } : {}) };
}

/**
 * The same draft, for the row that replaces its own (the bank's next version, a pending charge posted): the
 * answer is about that row now. Nothing else in it changes, so a different amount still asks you to look again.
 */
export function retarget(draft: Draft, rowId: RowId): Draft {
  const a = draft.answer;
  if (!a) return draft;
  const answer: Change =
    a.kind === "link" || a.kind === "notPayback" || a.kind === "paidBackFor" || a.kind === "setRestIsIncome"
      ? { ...a, paymentRowId: rowId }
      : a.kind === "carryOver"
        ? { ...a, toRowId: rowId }
        : a.kind === "keepPair" || a.kind === "unpair"
          ? a.askedOn !== undefined
            ? { ...a, askedOn: rowId }
            : { ...a, hiddenRowId: rowId }
          : "rowId" in a
          ? ({ ...a, rowId } as Change)
          : a;
  return { ...draft, answer };
}

/**
 * The rows a draft is on or names: its own row, the purchases a payback links or pays back for, the charge a refund
 * is of, the match it picks and the pending row it carries labels from. Planning it changes only these and what's on
 * them, so a screen holding them (and one step from them, `sliceRows`) plans it as the whole state would.
 */
export function draftRows(rowId: RowId, draft: Draft): RowId[] {
  const a = draft.answer;
  const named = (() => {
    switch (a?.kind) {
      case "link":
        return a.picks.flatMap((p) => ("rowId" in p.share ? [p.share.rowId] : []));
      case "paidBackFor":
        return a.picks.flatMap((p) => ("rowId" in p ? [p.rowId] : []));
      case "refund":
        return [a.of];
      case "pickTie":
        return a.pick ? [a.pick] : [];
      case "carryOver":
        return [a.fromRowId];
      default:
        return [];
    }
  })();
  return [...new Set([rowId, ...named])];
}

/** What Confirm sends for a draft, as one unit: the answer, then the category. */
export function draftUnit(rowId: RowId, draft: Draft): Change[] {
  return [
    ...(draft.answer ? [draft.answer] : []),
    ...(draft.categoryId !== undefined ? [{ kind: "setCategory" as const, rowId, categoryId: draft.categoryId }] : []),
  ];
}

// ---------------------------------------------------------------- the row as you drafted it

/** A stable text for any JSON value (keys sorted), so the same labels always read the same. */
function stable(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
}

/** Whether two drafts say the same thing (whatever order their keys came in). */
export const sameDraft = (a: Draft, b: Draft) => stable(a) === stable(b);

/** FNV-1a, two ways, as 16 hex characters: a short fingerprint (not a secret, and nothing about it is). */
function fingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/**
 * What you decided about a row, as a fingerprint: its labels as saved, its review mark, the pair it's in,
 * and the links from it. A draft made on one fingerprint is out of date once it differs: something saved
 * this row's labels since (its own screen, another device, a rule). The bank's amount is kept apart
 * (`StoredDraft.draftedAmount`), to say what changed.
 */
export function rowVersion(state: TabState, rowId: RowId, { rule: withRule = true } = {}): string {
  const counted = Object.entries(state.pairs).find(([, c]) => c === rowId)?.[0];
  const links = state.ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === rowId);
  // A payee rule answering it is a decision about it too (made, edited or deleted since, the answer moved). Only when
  // one does, so every fingerprint made before rules existed still reads the same.
  const row = findRow(state.ledger, rowId);
  const rule = row && withRule ? byRule(state.ledger, row)?.rule : undefined;
  return fingerprint(
    stable({
      labels: state.ledger.labels[rowId] ?? null,
      reviewed: !!state.reviewed[rowId],
      pair: state.pairs[rowId] ?? counted ?? null,
      links: links.map(stable).sort(),
      ...(rule ? { rule } : {}),
    }),
  );
}

/**
 * Whether a stored draft still stands, worked out on every read (never stored, so it can't go stale):
 * dropped when its row is gone, paired away, or the question it answered isn't asked any more; look
 * again when the bank changed the amount or its labels changed since; otherwise ready.
 */
export function draftStatus(state: TabState, pendingPicks: Record<RowId, RowId[]>, stored: StoredDraft): Pick<DraftView, "status" | "why"> {
  const row = findRow(state.ledger, stored.rowId);
  if (!row) return { status: "dropped", why: "This payment isn't here any more, so your answer was dropped." };
  if (row.removed) return { status: "dropped", why: `The bank dropped ${row.name}, so your answer was dropped.` };
  const answer = stored.draft.answer;
  // An answer about a pair (its amounts differ, or its pending side never went through) stands while the question is open.
  if (answer?.kind === "keepPair" || answer?.kind === "unpair") {
    // A new amount on either side is a new version of a row in the pair, so it asks you to look again below (`rowVersion`).
    if (!pairQuestions(state)[row.id]) return { status: "dropped", why: `${row.name}'s pair was answered already, so your answer was dropped.` };
  } else if (state.pairs[row.id]) return { status: "dropped", why: `${row.name} was matched as a transfer, so your answer was dropped.` };
  if (answer?.kind === "pickTie" && !state.ties[row.id]) return { status: "dropped", why: `${row.name}'s match was picked already, so your answer was dropped.` };
  if (answer?.kind === "carryOver" && !pendingPicks[row.id]?.includes(answer.fromRowId)) {
    return { status: "dropped", why: `${row.name}'s pending charge was picked already, so your answer was dropped.` };
  }
  if (row.amount !== stored.draftedAmount) {
    return { status: "look", why: `${row.name} changed from ${money(Math.abs(stored.draftedAmount))} to ${money(Math.abs(row.amount))} after you answered. Check it, then press Next.` };
  }
  if (rowVersion(state, row.id) !== stored.rowVersion) {
    // Named only when the rule is all that moved: the row as it was saved, the rule left out, is as you answered it.
    const rule = byRule(state.ledger, row)?.rule;
    if (rule && rowVersion(state, row.id, { rule: false }) === stored.rowVersion) return { status: "look", why: `Your ${payeeWords(rule.payee)} rule answers ${row.name} now. Check your answer, then press Next to keep it.` };
    return { status: "look", why: `${row.name} was changed somewhere else after you answered. Check your answer, then press Next to keep it.` };
  }
  return { status: "ready", why: null };
}

// ---------------------------------------------------------------- confirming

/** Which batch a card's draft goes in: a match or a pending pick first, then spending (it makes shares), then money in (it links them). */
const stage = (state: TabState, rowId: RowId, draft: Draft): number => {
  const kind = draft.answer?.kind;
  if (kind === "pickTie" || kind === "carryOver" || kind === "keepPair" || kind === "unpair") return 0;
  return (findRow(state.ledger, rowId)?.amount ?? 0) < 0 ? 1 : 2;
};

/**
 * The order Confirm writes drafts in: matches and pending picks, then spending, then money in, each as
 * given (To review's order). A payback that links a share only a drafted split makes finds it made.
 */
export function confirmOrder<T extends { rowId: RowId; draft: Draft }>(state: TabState, drafts: readonly T[]): T[] {
  return drafts
    .map((d, i) => ({ d, i, s: stage(state, d.rowId, d.draft) }))
    .sort((x, y) => x.s - y.s || x.i - y.i)
    .map(({ d }) => d);
}

/**
 * The state with drafts planned on top (in Confirm's order), for what a card offers: a money-in card sees
 * the shares a drafted split makes, and not the ones another drafted payback already takes. A draft that
 * doesn't plan is left out. Planned only, never checked or saved: what Confirm saves is checked on the
 * server, through the write path. `except` is the card on screen, whose own draft it leaves out.
 */
export function draftedState(state: TabState, drafts: readonly { rowId: RowId; draft: Draft }[], ctx: PlanContext, except?: RowId): TabState {
  let current = state;
  for (const step of planEach(state, drafts, ctx, except)) current = step.state;
  return current;
}

/**
 * The draft whose plan first makes `made` true, in Confirm's order, planned the way `draftedState` plans them: which
 * card in To review makes a share that's only drafted (the split on a purchase, or a payback that grows the sender a
 * share of it). Null when none does.
 */
export function draftThatMakes(state: TabState, drafts: readonly { rowId: RowId; draft: Draft }[], ctx: PlanContext, made: (state: TabState) => boolean): RowId | null {
  for (const step of planEach(state, drafts, ctx)) if (made(step.state)) return step.rowId;
  return null;
}

/** Each draft planned on top of the ones before it, in Confirm's order (a draft that doesn't plan leaves the state as it was). */
function* planEach(state: TabState, drafts: readonly { rowId: RowId; draft: Draft }[], ctx: PlanContext, except?: RowId): Generator<{ rowId: RowId; state: TabState }> {
  let current = state;
  for (const d of confirmOrder(state, drafts)) {
    if (d.rowId === except) continue;
    let next = current;
    let ok = true;
    for (const change of draftUnit(d.rowId, d.draft)) {
      const planned = plan(next, change, ctx);
      if (typeof planned === "string") {
        ok = false;
        break;
      }
      next = planned.next;
    }
    if (ok) current = next;
    yield { rowId: d.rowId, state: current };
  }
}

/** What confirming changes in the numbers that count: your spend in each month it touches, and what each person owes you today. */
export interface WhatChanges {
  months: { month: string; before: Cents; after: Cents }[];
  owedToYou: { before: Cents; after: Cents };
  people: { person: string; before: Cents; after: Cents }[];
}

const lastDay = (month: string): LocalDate => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(d).padStart(2, "0")}`;
};

/**
 * The numbers before and after, from the ledger (computed, never stored): only what moves. The months are those
 * of every row whose labels the batch changed (a drafted "what did they pay you back for?" changes the purchase it
 * picks, in that purchase's month), plus the drafted rows themselves.
 */
export function whatChanges(before: TabState, after: TabState, rowIds: readonly RowId[]): WhatChanges {
  const touched = new Set(rowIds);
  for (const row of after.ledger.rows) {
    if (stable(effectiveLabels(before.ledger, row)) !== stable(effectiveLabels(after.ledger, row))) touched.add(row.id);
  }
  const months = [
    ...new Set(
      [...touched].flatMap((id) => {
        const row = findRow(before.ledger, id);
        return row ? [purchaseDate(row, NEW_YORK).slice(0, 7)] : [];
      }),
    ),
  ].sort();
  const spendIn = (state: TabState, month: string) => totals(state.ledger, { from: `${month}-01`, to: lastDay(month), tz: NEW_YORK }).yourSpend;
  const owedBefore = owedToYou(before.ledger);
  const owedAfter = owedToYou(after.ledger);
  const people = [...new Set([...Object.keys(owedBefore.byPerson), ...Object.keys(owedAfter.byPerson)])].flatMap((person) => {
    const b = owedBefore.byPerson[person] ?? 0;
    const a = owedAfter.byPerson[person] ?? 0;
    return a === b ? [] : [{ person, before: b, after: a }];
  });
  return {
    months: months.map((month) => ({ month, before: spendIn(before, month), after: spendIn(after, month) })).filter((m) => m.before !== m.after),
    owedToYou: { before: owedBefore.total, after: owedAfter.total },
    people,
  };
}

/** A row's labels as they read now (for a card reopened on its draft). */
export const labelsOf = (state: TabState, rowId: RowId) => {
  const row = findRow(state.ledger, rowId);
  return row ? effectiveLabels(state.ledger, row) : null;
};
