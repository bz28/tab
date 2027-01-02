/**
 * Every change a person (or the sync, or a rule) can make, and how each one
 * is planned: as a new state, built with @tab/ledger's money math. Planning
 * refuses what can't be saved, in plain words. `apply.ts` then checks every
 * rule on the result and turns it into patches.
 */
import {
  droppedSettlements,
  applyRefund,
  carryOver,
  changedByYou,
  addPerson,
  effectiveLabels,
  findRow,
  findTransfers,
  isLocalDate,
  justMe,
  leftOnPayment,
  linkToPerson,
  linkToShares,
  ME,
  NEW_YORK,
  notMine,
  notPayback,
  onMe,
  onMeFor,
  paidAnotherWay,
  paidBackFor,
  possibleMatches,
  paidInCash,
  purchaseDate,
  sameName,
  rememberedAs,
  teachesName,
  removePerson,
  sameRef,
  setRestIsIncome,
  settledOn,
  splitCustom,
  splitEven,
  unlink,
  unsettle,
  type CategoryId,
  type Cents,
  type Ledger,
  type LedgerError,
  type LocalDate,
  type PairingInput,
  type PersonId,
  type PaidFor,
  type Person,
  type Pick,
  type Result,
  type Row,
  type RowId,
  type RowType,
  type Settlement,
  type Share,
  type ShareRef,
} from "@tab/ledger";

import { planAddedRow } from "./added-rows";
import { typeFits } from "@tab/ledger";
import { planRule, type RuleChange } from "./rules";
import { fileAsIncome, linksOff, pairBreaks, retypeRow, takeBackShare } from "./retype";
import { pairQuestions } from "./pair-check";
import { DEFAULT_BANK_MAP, DEFAULT_CATEGORIES, mainOf } from "./default-categories";
import {
  activeCategories,
  categoryName,
  categoryProblem,
  clearLoose,
  editableRow,
  flagLoose,
  archiveLandsIn,
  liveCategory,
  markReviewed,
  moveRowSlots,
  personName,
  droppedWords,
  refWords,
  withLedger,
} from "./plan-parts";
import { bankCategoryOf, deepEqual, keepApart, withBankMap, withLanded, type Category, type CategoryColor, type Loose, type PairAmounts, type TabState, type Who } from "./state";
import { bankWords, ledgerErrorWords, money, OWED_BEFORE_TAB, paidHowWords, sentence, signedMoney } from "./words";
import { venmoUsername } from "../venmo";
import { nameProblem } from "../names";
import { formatCount } from "@/lib/counts";

/** What a payback paid for: a purchase, a starting balance, or what they owed before Tab that isn't in Tab yet (`beforeTab`). */
export type PaidBackPick = PaidFor | { beforeTab: true; amount: Cents };

export type Change =
  // A row's labels
  /**
   * A row's type. A row paired as the same money keeps its pair (and so stays a Transfer) unless `unpair`:
   * then the pair goes in the same change (one history entry, one Undo), as Unpair would.
   */
  | {
      kind: "setType";
      rowId: RowId;
      type: RowType;
      unpair?: boolean | undefined;
      /**
       * Money in that stops being a Payback loses its links. Those that made someone's share ("What did Sam pay you back
       * for?") take that share off too when this says so ("They weren't in these"), as Unlink's `takeShare` does; else the
       * shares stay, owed. In the same change, one Undo.
       */
      takeShares?: boolean | undefined;
    }
  | { kind: "setCategory"; rowId: RowId; categoryId: CategoryId | null }
  | { kind: "setNote"; rowId: RowId; note: string }
  | { kind: "review"; rowId: RowId }
  | { kind: "splitEven"; rowId: RowId; people: PersonId[] }
  | { kind: "splitCustom"; rowId: RowId; shares: Share[] }
  | { kind: "justMe"; rowId: RowId }
  | { kind: "notMine"; rowId: RowId; people: PersonId[] }
  | { kind: "addPerson"; rowId: RowId; person: PersonId }
  | { kind: "removePerson"; rowId: RowId; person: PersonId }
  /** `takeShares`: as setType's, for the links a payback had ("They weren't in these"). */
  | { kind: "refund"; rowId: RowId; of: RowId; takeShares?: boolean | undefined }
  /** The bank replaced a row (a pending charge posted, or a new version): your labels move to the new one. */
  | { kind: "carryOver"; fromRowId: RowId; toRowId: RowId }
  // Money in, and how shares end
  /** `sender`: who you said sent it ("Who is this?" on money in): their shares are the picks, and the payment's name is remembered as them. */
  | { kind: "link"; paymentRowId: RowId; picks: Pick[]; sender?: PersonId | undefined }
  | { kind: "linkToPerson"; paymentRowId: RowId; person: PersonId; amount?: Cents | undefined }
  /**
   * Take a link off. `takeShare`: the link made the share it pays ("What did Sam pay you back for?" put Sam on the
   * purchase), and Sam wasn't in it: the share goes too, in the same change (`takeBack`). Without it the share stays.
   */
  | { kind: "unlink"; paymentRowId: RowId; share: ShareRef; takeShare?: boolean | undefined }
  | { kind: "paidInCash"; share: ShareRef; amount?: Cents | undefined }
  | { kind: "onMe"; share: ShareRef; amount?: Cents | undefined }
  /**
   * "I covered it" on a person's page: `amount` of what they owe is on you, over their purchases' open shares oldest
   * first, or the shares you pick in that order (`onMeFor`, the same spread as a payment another way). One "On me"
   * settlement per share it reaches, all in this one change: one history entry, one Undo.
   */
  | { kind: "onMeFor"; person: PersonId; amount: Cents; shares?: ShareRef[] | undefined }
  | { kind: "unsettle"; settlement: "cash" | "onMe"; share: ShareRef }
  | { kind: "setRestIsIncome"; paymentRowId: RowId; restIsIncome: boolean }
  | { kind: "notPayback"; paymentRowId: RowId }
  /**
   * "What did Sean pay you back for?": for each purchase picked, the sender gets a share of that much (out of
   * yours), and the payment is linked to it. The sender is someone of yours, or a name: the one person with
   * exactly that name, or someone new. What the picks leave stays on the payment only when `leaveRest` says so, and
   * `restIsIncome` says what it is then: counted as income, or left to link later (the same label `setRestIsIncome` sets).
   * A `beforeTab` pick is what they owed before Tab, not in Tab yet: it becomes a starting balance of that much
   * (dated your start date), which the payment pays, in the same change.
   */
  | { kind: "paidBackFor"; paymentRowId: RowId; from: { person: PersonId } | { name: string }; picks: PaidBackPick[]; leaveRest?: boolean | undefined; restIsIncome?: boolean | undefined }
  /**
   * Paid back off your accounts: cash, or another way you name. Covers their open shares oldest first, or the
   * shares you pick, as cash settlements tagged with its id. With `id`: an edit of that payment, all of it.
   */
  | {
      kind: "paidAnotherWay";
      id?: string | undefined;
      person: PersonId;
      amount: Cents;
      date: LocalDate;
      how: string;
      note?: string | undefined;
      shares?: ShareRef[] | undefined;
    }
  | { kind: "removeCashPayment"; id: string }
  // The same money in two places
  | { kind: "pairTransfer"; hiddenRowId: RowId; countedRowId: RowId }
  /**
   * `askedOn`: the row the question sits on when it isn't the hidden one (the pair's counted row, still here, when its
   * hidden pending side never went through: `pairQuestions`, D15), so To review's answer is that card's.
   */
  | { kind: "unpair"; hiddenRowId: RowId; askedOn?: RowId }
  /**
   * A pair Tab asks about (`pairQuestions`) is still the same money, at the amounts you saw: its amounts came to differ
   * (it stays paired, and Tab asks again only if either changes, D14), or its pending side never went through (it stays
   * paired, the side still here the one that counts, and Tab doesn't ask again, D15). `askedOn` as for unpair.
   */
  | { kind: "keepPair"; hiddenRowId: RowId; amounts: PairAmounts; askedOn?: RowId }
  /**
   * The sync's only (never from the browser): a pair whose counted side the bank dropped while pending, its hidden side
   * still here, turns around so the live side counts at once (`turnAround`, D15).
   */
  | { kind: "turnPair"; hiddenRowId: RowId }

  /** A tie: which of its possible matches `rowId` is the same money as, or none ("neither"). */
  | { kind: "pickTie"; rowId: RowId; pick: RowId | null }
  /** "It's handled": one flag that came loose (on `rowId`) is answered without relinking it. */
  | { kind: "dismissLoose"; rowId: RowId; item: Loose }
  /**
   * "It's handled" on a payback through a row the bank dropped (`droppedSettlements`): that one settlement comes off,
   * nothing else (a payment another way keeps its other pieces exactly, and goes when it was its last). No number
   * moves: it already counts nowhere. Refused on a settlement that counts.
   */
  | { kind: "takeOffDropped"; settlement: "link" | "cash"; share: ShareRef; paymentRowId?: RowId | undefined; cashPaymentId?: string | undefined }
  // Categories
  | { kind: "createCategory"; name: string; parentId: CategoryId | null; color: CategoryColor }
  | { kind: "renameCategory"; id: CategoryId; name: string }
  | { kind: "setParent"; id: CategoryId; parentId: CategoryId | null }
  | { kind: "setColor"; id: CategoryId; color: CategoryColor }
  /**
   * Archive a category (and the ones under it), or bring it back (with them). Archiving moves the bank
   * categories that land in it to `bankTo` (default: the category it sits under, else No category: `archiveLandsIn`),
   * so no new row ever lands in an archived one.
   */
  | { kind: "archiveCategory"; id: CategoryId; archived: boolean; bankTo?: CategoryId | null | undefined }
  | { kind: "mergeCategory"; from: CategoryId; into: CategoryId }
  | { kind: "mapBankCategory"; name: string; categoryId: CategoryId | null }
  /** The sync only, once per user: Tab's starting categories and where the bank's land, never over yours (default-categories.ts). */
  | { kind: "addDefaultCategories" }
  /**
   * The sync only: labels a remap, an archive or a merge wrote on rows you never labeled (before those stopped writing
   * any), which your history shows no one else ever set (`remapOnly`), come off. Each row keeps its category where it
   * landed (`landed`) and is as the bank labeled it again, its type the one the bank's words give it.
   */
  | { kind: "backToAsIs"; rowIds: RowId[] }
  // People, and debts from before Tab
  /** Someone new, and what they already owed you from before Tab when you say (a starting balance), in one change. */
  | { kind: "createPerson"; name: string; owes?: { amount: Cents; date: LocalDate } | undefined }
  /** Stop matching a sender name to the person Tab remembered it as (a person's page, "goes by"). */
  | { kind: "forgetName"; name: string }
  | { kind: "renamePerson"; id: PersonId; name: string }
  /** Their Venmo username, for Remind and "Request $X on Venmo" (a leading @ dropped); "" clears it. */
  | { kind: "setVenmoHandle"; id: PersonId; handle: string }
  /** Remove someone: only when nothing in Tab mentions them (no share, starting balance or payment), so no history is lost. */
  | { kind: "deletePerson"; id: PersonId }
  | { kind: "setStartingBalance"; id?: string | undefined; person: PersonId; amount: Cents; date: LocalDate }
  | { kind: "removeStartingBalance"; id: string }
  // Rows you add yourself (added-rows.ts): money your bank won't show. Only these can be edited or deleted.
  /** A row of your own: `amount` signed (money out negative), what it was, the day, how it was paid ("Cash" or your words), and a category for money out. */
  | { kind: "addRow"; amount: Cents; date: LocalDate; name: string; how: string; categoryId?: CategoryId | null | undefined; people?: PersonId[] | undefined }
  /** A row you added, as you now say it was: its next version, with everything on it carried over. */
  | { kind: "editRow"; rowId: RowId; amount: Cents; date: LocalDate; name: string; how: string }
  /** A row you added, gone, with what was on it (its split, links to and from it): Undo brings it all back. */
  | { kind: "deleteRow"; rowId: RowId }
  // Payee rules (rules.ts): the type or category every payment with one payee gets, unless you changed it yourself.
  | RuleChange;

export type ChangeKind = Change["kind"];

/** What the planner may use besides the state: who's changing it, and fresh ids for new things. */
export interface PlanContext {
  who: Who;
  newId: () => string;
}

/** A planned change: the state after it, what to call it, and what came loose. */
export interface Planned {
  next: TabState;
  what: string;
  before: string;
  after: string;
  /** The main thing it changed: a row, a category, a person or a starting balance. */
  entityId: string;
  /** The row it's about, when there is one. */
  rowId?: RowId;
  /** Things that came loose and are now flagged. */
  loose: Loose[];
}

// ---------------------------------------------------------------- helpers

/** "Alex Chen's share of Los Tacos", or with an amount "Alex Chen's $20.00 on Los Tacos". */

function splitWords(state: TabState, rowId: RowId): string {
  const row = findRow(state.ledger, rowId);
  if (!row) return "none";
  const labels = effectiveLabels(state.ledger, row);
  if (labels.shares.length === 1 && labels.shares[0]?.person === ME) return "just you";
  return labels.shares.map((s) => `${personName(state, s.person)} ${money(Math.abs(s.amount))}`).join(", ");
}

/** What the pairing rules (@tab/ledger) read from a state. */
export const pairingInput = (state: TabState): PairingInput => ({
  rows: state.ledger.rows,
  accounts: state.accounts,
  labels: state.ledger.labels,
  settlements: state.ledger.settlements,
  pairs: state.pairs,
  apart: state.apart,
});

/**
 * Ties are derived, never stored: exactly what the pairing rules find on the
 * state. Loading a state computes them, and the write path recomputes them
 * after every change and undo, so no change can leave one stale.
 */
export const withTies = (state: TabState): TabState => ({ ...state, ties: findTransfers(pairingInput(state)).ties });


const fail = (error: LedgerError) => ledgerErrorWords(error);

/**
 * One person per name: a name someone has as their own is theirs, so a sender name remembered as someone else stops
 * being remembered the moment a person gets it (someone new, a rename). In the same change, with its history and Undo.
 */
function ownName(ledger: TabState["ledger"], name: string): TabState["ledger"] {
  const names = ledger.senderNames ?? [];
  const kept = names.filter((n) => !sameName(n.name, name));
  return kept.length === names.length ? ledger : { ...ledger, senderNames: kept };
}

/**
 * Someone new, through the one definition every flow uses (People's + Add person, a payback from someone Tab
 * doesn't know yet): a name of their own, not one you already have. Returns the state with them in it.
 */
function newPerson(state: TabState, name: string, ctx: PlanContext): { state: TabState; person: Person } | string {
  const problem = nameProblem(name, state.ledger.people.map((p) => p.name));
  if (problem) return problem;
  const person = { id: ctx.newId(), name: name.trim() };
  return { state: withLedger(state, ownName({ ...state.ledger, people: [...state.ledger.people, person] }, person.name)), person };
}

/** A starting balance's amount and day, or why not: what they owe you, more than $0 in whole cents, on a real day. */
function balanceProblem(amount: Cents, date: LocalDate): string | null {
  if (!Number.isSafeInteger(amount) || amount <= 0) return "A starting balance is what they owe you: more than $0, in whole cents";
  return isLocalDate(date) ? null : "Pick a real date";
}

/**
 * A payback's picks with what they owed before Tab made real: a `beforeTab` pick (at most one) becomes a new starting
 * balance for the sender of exactly that much, dated your start date (the payment's own day before you have one), and
 * the pick pays it. The balance and the link are one change, so its history shows both and Undo takes both back.
 */
function beforeTabBalance(
  state: TabState,
  payment: Row,
  person: PersonId,
  picks: readonly PaidBackPick[],
  ctx: PlanContext,
): { state: TabState; picks: PaidFor[] } | string {
  const asked = picks.filter((p) => "beforeTab" in p);
  if (asked.length === 0) return { state, picks: picks as PaidFor[] };
  if (asked.length > 1) return `${sentence(OWED_BEFORE_TAB)} is one amount: pick it once`;
  const [pick] = asked;
  const date = state.startDate || purchaseDate(payment, NEW_YORK);
  const problem = pick ? balanceProblem(pick.amount, date) : null;
  if (!pick || problem) return problem ?? "Pick what they paid you back for";
  const balance = { id: ctx.newId(), person, amount: pick.amount, date };
  const next = withLedger(state, { ...state.ledger, startingBalances: [...state.ledger.startingBalances, balance] });
  return { state: next, picks: picks.map((p) => ("beforeTab" in p ? { startingBalanceId: balance.id, amount: p.amount } : p)) };
}

/** The person a payback is from: someone of yours, the one person with exactly that name, or someone new. */
function senderOf(state: TabState, from: { person: PersonId } | { name: string }, ctx: PlanContext): { state: TabState; person: Person } | string {
  if ("person" in from) {
    const person = state.ledger.people.find((p) => p.id === from.person && p.id !== ME);
    return person ? { state, person } : "That person isn't here";
  }
  const named = state.ledger.people.filter((p) => p.id !== ME && sameName(p.name, from.name));
  if (named.length > 1) return `Two people are named ${from.name.trim()}: pick one`;
  const [person] = named;
  return person ? { state, person } : newPerson(state, from.name, ctx);
}

/**
 * Saying who sent a payment teaches Tab the name it came from: a payment from "Sam P" paid back to Sam Park remembers
 * that "Sam P" is Sam Park, so the next one from "Sam P" matches him by itself (`senderMatch`). Only an answer that
 * says who sent it teaches (a payback's `from`, a link's `sender`: "Who is this?" on money in), never a link made for
 * someone from their share or their page, where a friend may pay for another. Only a name the row reads as a person
 * (`party`) is remembered, never a bank's own words ("Mobile deposit"), and never a name that's exactly another of
 * your people's own (that name is theirs). A name that is already theirs needs nothing; one remembered as someone
 * else moves to them. Part of the same change, so its history shows it and Undo takes it back with the payback.
 */
function rememberSender(state: TabState, row: { party?: string | undefined }, personId: PersonId): { state: TabState; words: string } {
  const party = row.party?.trim();
  const person = state.ledger.people.find((p) => p.id === personId && p.id !== ME);
  if (!party || !person) return { state, words: "" };
  const names = state.ledger.senderNames ?? [];
  const others = names.filter((n) => !sameName(n.name, party));
  if (sameName(person.name, party)) {
    // Their own name: nothing to remember, and no other person may keep it.
    return others.length === names.length ? { state, words: "" } : { state: withLedger(state, { ...state.ledger, senderNames: others }), words: "" };
  }
  // Another person's own name is theirs (and never remembered for anyone: `ownName` clears it when they get it).
  if (!teachesName(state.ledger.people, party, person.id) || rememberedAs(state.ledger, party) === person.id) return { state, words: "" };
  return { state: withLedger(state, { ...state.ledger, senderNames: [...others, { name: party, person: person.id }] }), words: ` · ${party} is ${person.name}` };
}

/** The one person a set of picks pays back, if they're all one person's (a payment pays one person's shares). */
function personOfPicks(state: TabState, shares: readonly ShareRef[]): PersonId | null {
  const people = new Set(
    shares.map((share) => ("rowId" in share ? share.person : (state.ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.person ?? ""))),
  );
  const [only] = [...people];
  return people.size === 1 && only ? only : null;
}

/** How a payment another way was made, in your words: "Cash" or what you typed. */
function howProblem(how: string, note: string | undefined): string | null {
  if (!how.trim()) return "Say how they paid you";
  if (how.trim().length > 40) return "Keep how they paid under 40 characters";
  return (note ?? "").trim().length > 200 ? "Keep the note under 200 characters" : null;
}

type Outcome = Planned | string;

/** A change to one row's split, through the ledger: flags what came loose, and marks it reviewed. */
function splitChange(
  state: TabState,
  rowId: RowId,
  result: Result<{ ledger: Ledger; loose: Settlement[] }>,
  what: string,
): Outcome {
  if (!result.ok) return fail(result.error);
  const before = splitWords(state, rowId);
  const flagged = flagLoose(withLedger(clearLoose(state, rowId), result.value.ledger), result.value.loose);
  const next = markReviewed(flagged.state, rowId);
  return { next, what, before, after: splitWords(next, rowId), entityId: rowId, rowId, loose: flagged.loose };
}

/**
 * A share you settle again (linked, paid in cash, on me) answers any flag that
 * a payback for it came loose, on whichever row that flag sits (a refund or
 * transfer's own flags couldn't otherwise be cleared from the share).
 */
function clearLooseFor(state: TabState, shares: ShareRef[]): TabState {
  let changed = false;
  const loose: TabState["loose"] = {};
  for (const [rowId, items] of Object.entries(state.loose)) {
    const kept = items.filter((x) => !(x.kind === "link" && shares.some((s) => sameRef(s, x.share))));
    if (kept.length !== items.length) changed = true;
    if (kept.length) loose[rowId] = kept;
  }
  return changed ? { ...state, loose } : state;
}

/** A change to how one share ended (cash, on me), through the ledger. */
function settleChange(state: TabState, share: ShareRef, result: Result<Ledger>, what: string, after: string, before = refWords(state, share)): Outcome {
  if (!result.ok) return fail(result.error);
  const rowId = "rowId" in share ? share.rowId : undefined;
  const entityId = "rowId" in share ? share.rowId : share.startingBalanceId;
  return {
    next: withLedger(state, result.value),
    what,
    before,
    after,
    entityId,
    ...(rowId ? { rowId } : {}),
    loose: [],
  };
}

/** A share the caller named must be one Tab knows (on a row that's here, or a starting balance that's here). */
function knownShare(state: TabState, share: ShareRef): string | null {
  if ("startingBalanceId" in share) {
    return state.ledger.startingBalances.some((b) => b.id === share.startingBalanceId) ? null : "That starting balance isn't here";
  }
  const row = findRow(state.ledger, share.rowId);
  if (!row) return "That row isn't here";
  return effectiveLabels(state.ledger, row).shares.some((s) => s.person === share.person) ? null : "That share isn't here";
}

// ---------------------------------------------------------------- the planner

export function plan(state: TabState, change: Change, ctx: PlanContext): Outcome {
  const ledger = state.ledger;
  switch (change.kind) {
    case "setType": {
      const row = editableRow(state, change.rowId);
      if (typeof row === "string") return row;
      if (!typeFits(change.type, row)) {
        if (row.added && typeFits(change.type, { amount: row.amount })) return "A payment you added is Spending, Income or a Payback: never a transfer or a refund";
        return change.type === "Spending" ? "Spending is money out" : `${change.type} is money in`;
      }
      if (change.type === "Refund") return "Pick the charge it refunds";
      const before = effectiveLabels(ledger, row).type;
      // A type the pair can't keep means unpairing it, said out loud (`pairBreaks`).
      const pair = pairBreaks(state, row.id, change.type);
      let from = state;
      let unpaired = "";
      if (pair) {
        const other = findRow(ledger, pair.other);
        if (!change.unpair) return `It's paired with ${other?.name ?? "another row"} as the same money: unpair it to make it ${change.type}`;
        const planned = plan(state, { kind: "unpair", hiddenRowId: pair.hidden }, ctx);
        if (typeof planned === "string") return planned;
        from = planned.next;
        unpaired = `, unpaired from ${other?.name ?? "its pair"}`;
      }
      // A new type answers the payment's old flags; then, if it's no longer a payback, its links come off by the one step
      // refund takes too (`linksOff`): flagged to link again, and named in the history.
      const cleared = clearLoose(from, row.id);
      let off = { state: cleared, loose: [] as Loose[], words: "" };
      if (change.type !== "Payback") {
        const out = linksOff(cleared, row.id, !!change.takeShares);
        if (typeof out === "string") return out;
        off = out;
      }
      const taken = off.words;
      const loose = off.loose;
      const retyped = retypeRow(off.state, row.id, change.type);
      const filed = change.type === "Income" ? fileAsIncome(retyped.state, row.id) : { state: retyped.state, words: "" };
      return {
        next: markReviewed(filed.state, row.id),
        what: "Type",
        before,
        after: `${change.type}${filed.words}${unpaired}${taken}`,
        entityId: row.id,
        rowId: row.id,
        loose: [...loose, ...retyped.loose],
      };
    }
    case "setCategory": {
      const row = editableRow(state, change.rowId);
      if (typeof row === "string") return row;
      const problem = categoryProblem(state, change.categoryId);
      if (problem) return problem;
      const labels = effectiveLabels(ledger, row);
      const next = withLedger(state, { ...ledger, labels: { ...ledger.labels, [row.id]: { ...labels, categoryId: change.categoryId } } });
      return {
        next: markReviewed(next, row.id),
        what: "Category",
        before: categoryName(state, labels.categoryId),
        after: categoryName(state, change.categoryId),
        entityId: row.id,
        rowId: row.id,
        loose: [],
      };
    }
    case "setNote": {
      if (!findRow(ledger, change.rowId)) return "That row isn't here";
      const note = change.note.trim();
      if (note.length > 500) return "Keep the note under 500 characters";
      const notes = { ...state.notes };
      if (note) notes[change.rowId] = note;
      else delete notes[change.rowId];
      return { next: { ...state, notes }, what: "Note", before: state.notes[change.rowId] ?? "none", after: note || "none", entityId: change.rowId, rowId: change.rowId, loose: [] };
    }
    case "review": {
      if (!findRow(ledger, change.rowId)) return "That row isn't here";
      if (state.ties[change.rowId]) return "Pick its match first";
      const next = markReviewed(clearLoose(state, change.rowId), change.rowId);
      return { next, what: "Review", before: "To review", after: "Reviewed", entityId: change.rowId, rowId: change.rowId, loose: [] };
    }
    case "splitEven":
    case "splitCustom":
    case "justMe":
    case "notMine":
    case "addPerson":
    case "removePerson": {
      const row = editableRow(state, change.rowId);
      if (typeof row === "string") return row;
      switch (change.kind) {
        case "splitEven":
          return splitChange(state, row.id, splitEven(ledger, row.id, change.people), "Split");
        case "splitCustom":
          return splitChange(state, row.id, splitCustom(ledger, row.id, change.shares), "Split");
        case "justMe":
          return splitChange(state, row.id, justMe(ledger, row.id), "Split");
        case "notMine":
          return splitChange(state, row.id, notMine(ledger, row.id, change.people), "Split");
        case "addPerson":
          return splitChange(state, row.id, addPerson(ledger, row.id, change.person), `Added ${personName(state, change.person)}`);
        case "removePerson":
          return splitChange(state, row.id, removePerson(ledger, row.id, change.person), `Removed ${personName(state, change.person)}`);
      }
      break;
    }
    case "refund": {
      const row = editableRow(state, change.rowId);
      if (typeof row === "string") return row;
      const pair = pairBreaks(state, row.id, "Refund");
      if (pair) return `It's paired with ${findRow(ledger, pair.other)?.name ?? "another row"} as the same money: unpair it to make it a refund`;
      const charge = findRow(ledger, change.of);
      if (!charge) return "That charge isn't here";
      // A refund pays nobody back: its links come off first, the same step a new type takes (`linksOff`).
      const off = linksOff(clearLoose(state, row.id), row.id, !!change.takeShares);
      if (typeof off === "string") return off;
      const result = applyRefund(off.state.ledger, row.id, change.of);
      if (!result.ok) return fail(result.error);
      const flagged = flagLoose(withLedger(off.state, result.value.ledger), result.value.loose);
      return {
        next: markReviewed(flagged.state, row.id),
        what: "Refund",
        before: effectiveLabels(ledger, row).type,
        after: `Refund of ${charge.name} ${signedMoney(charge.amount)}${off.words}`,
        entityId: row.id,
        rowId: row.id,
        loose: [...off.loose, ...flagged.loose],
      };
    }
    case "link":
    case "linkToPerson": {
      const row = findRow(ledger, change.paymentRowId);
      if (!row) return "That payment isn't here";
      if (change.kind === "link") {
        for (const pick of change.picks) {
          const problem = knownShare(state, pick.share);
          if (problem) return problem;
        }
      } else if (!ledger.people.some((p) => p.id === change.person)) {
        return "That person isn't here";
      }
      const result =
        change.kind === "link"
          ? linkToShares(ledger, row.id, change.picks)
          : linkToPerson(ledger, row.id, change.person, NEW_YORK, change.amount);
      if (!result.ok) return fail(result.error);
      if (result.value.links.length === 0) return "Nothing to link: pick a share that's still owed";
      const settled = clearLooseFor(clearLoose(state, row.id), result.value.links.map((l) => l.share));
      const linked = markReviewed(withLedger(settled, result.value.ledger), row.id);
      // Only when you said who sent it, and it's whose shares these are.
      const sender = change.kind === "link" && change.sender && personOfPicks(state, result.value.links.map((l) => l.share)) === change.sender ? change.sender : null;
      const remembered = sender ? rememberSender(linked, row, sender) : { state: linked, words: "" };
      const next = remembered.state;
      const pieces = result.value.links.map((l) => `${refWords(state, l.share)} ${money(l.amount)}`).join(", ") + remembered.words;
      return { next, what: "Linked", before: `${signedMoney(row.amount)} from ${row.name}`, after: pieces, entityId: row.id, rowId: row.id, loose: [] };
    }
    case "unlink": {
      const link = ledger.settlements.find((s) => s.kind === "link" && s.paymentRowId === change.paymentRowId && sameRef(s.share, change.share));
      if (!link) return "That link isn't here";
      const before = refWords(state, change.share, link.amount);
      if (!change.takeShare) {
        const next = withLedger(state, unlink(ledger, change.paymentRowId, change.share));
        return { next, what: "Unlinked", before, after: "open again", entityId: change.paymentRowId, rowId: change.paymentRowId, loose: [] };
      }
      if (!("rowId" in change.share)) return "A starting balance stays: just unlink it";
      const taken = takeBackShare(state, change.paymentRowId, change.share);
      if (typeof taken === "string") return taken;
      return { next: taken.state, what: "Unlinked", before, after: taken.words, entityId: change.paymentRowId, rowId: change.paymentRowId, loose: taken.loose };
    }
    case "paidInCash":
    case "onMe": {
      const problem = knownShare(state, change.share);
      if (problem) return problem;
      const result = change.kind === "paidInCash" ? paidInCash(ledger, change.share, change.amount) : onMe(ledger, change.share, change.amount);
      // "On me: Alex Chen's $20.00 on Los Tacos → now your spend".
      const amount = result.ok ? settledOn(result.value, change.share) - settledOn(ledger, change.share) : 0;
      const words = `${refWords(state, change.share, amount)}`;
      return change.kind === "paidInCash"
        ? settleChange(clearLooseFor(state, [change.share]), change.share, result, "Paid in cash", "paid back in cash", words)
        : settleChange(clearLooseFor(state, [change.share]), change.share, result, "On me", "now your spend", words);
    }
    case "onMeFor": {
      const person = ledger.people.find((p) => p.id === change.person && p.id !== ME);
      if (!person) return "That person isn't here";
      for (const share of change.shares ?? []) {
        const known = knownShare(state, share);
        if (known) return known;
      }
      const result = onMeFor(ledger, person.id, change.amount, NEW_YORK, change.shares);
      if (!result.ok) return fail(result.error);
      const { pieces } = result.value;
      // "On me: Alex Chen's $20.00 on Los Tacos, Alex Chen's $9.45 on Uber → now your spend".
      return {
        next: withLedger(clearLooseFor(state, pieces.map((p) => p.share)), result.value.ledger),
        what: "On me",
        before: pieces.map((p) => refWords(state, p.share, p.amount)).join(", "),
        after: `now your spend, ${money(change.amount)}`,
        entityId: person.id,
        loose: [],
      };
    }
    case "unsettle": {
      // A piece of a payment another way isn't undone here: it's that payment's, edited or removed as one.
      const exists = ledger.settlements.some((s) => s.kind === change.settlement && sameRef(s.share, change.share) && !(s.kind === "cash" && s.cashPaymentId));
      if (!exists) return change.settlement === "cash" ? "That isn't marked paid in cash" : "That isn't on you";
      return settleChange(state, change.share, { ok: true, value: unsettle(ledger, change.settlement, change.share) }, change.settlement === "cash" ? "Not paid in cash" : "Not on me", "open again");
    }
    case "setRestIsIncome": {
      const row = editableRow(state, change.paymentRowId);
      if (typeof row === "string") return row;
      const result = setRestIsIncome(ledger, row.id, change.restIsIncome);
      if (!result.ok) return fail(result.error);
      const next = markReviewed(withLedger(clearLoose(state, row.id), result.value), row.id);
      const words = (on: boolean) => (on ? "the rest is income" : "the rest waits to be linked");
      return { next, what: "What's left", before: words(!change.restIsIncome), after: words(change.restIsIncome), entityId: row.id, rowId: row.id, loose: [] };
    }
    case "notPayback": {
      const row = editableRow(state, change.paymentRowId);
      if (typeof row === "string") return row;
      const result = notPayback(ledger, row.id);
      if (!result.ok) return fail(result.error);
      const flagged = flagLoose(withLedger(clearLoose(state, row.id), result.value.ledger), result.value.loose);
      const filed = fileAsIncome(flagged.state, row.id);
      return { next: markReviewed(filed.state, row.id), what: "Not a payback", before: effectiveLabels(ledger, row).type, after: `Income${filed.words}`, entityId: row.id, rowId: row.id, loose: flagged.loose };
    }
    case "paidBackFor": {
      const payment = editableRow(state, change.paymentRowId);
      if (typeof payment === "string") return payment;
      if (change.picks.length === 0) return "Pick what they paid you back for";
      const named = senderOf(state, change.from, ctx);
      if (typeof named === "string") return named;
      const left = leftOnPayment(ledger, payment.id);
      const total = change.picks.reduce((sum, p) => sum + p.amount, 0);
      if (total < left && !change.leaveRest) return `That adds up to ${money(total)} of ${money(left)}: change an amount, or leave the rest on the payment`;
      const before = beforeTabBalance(named.state, payment, named.person.id, change.picks, ctx);
      if (typeof before === "string") return before;
      const sender = { ...named, state: before.state };
      const linked = paidBackFor(sender.state.ledger, payment.id, sender.person.id, before.picks);
      if (!linked.ok) return fail(linked.error);
      // What the picks leave is said in the same change: counted as income, or left to link later ("$X left").
      const rest = total < left && change.restIsIncome !== undefined ? setRestIsIncome(linked.value.ledger, payment.id, change.restIsIncome) : null;
      if (rest && !rest.ok) return fail(rest.error);
      const result = rest ? { ok: true as const, value: { ...linked.value, ledger: rest.value } } : linked;
      // As any link does, settling a share again answers a flag that an earlier payback for it came loose.
      const settled = clearLooseFor(clearLoose(sender.state, payment.id), result.value.links.map((l) => l.share));
      const flagged = flagLoose(withLedger(settled, result.value.ledger), result.value.loose);
      const reviewed = change.picks.reduce((st, p) => ("rowId" in p ? markReviewed(st, p.rowId) : st), markReviewed(flagged.state, payment.id));
      const remembered = rememberSender(reviewed, payment, sender.person.id);
      const next = remembered.state;
      const restWords = total < left && change.restIsIncome ? `, the ${money(left - total)} left is income` : "";
      const pieces = result.value.links.map((l) => `${refWords(next, l.share)} ${money(l.amount)}`).join(", ") + restWords + remembered.words;
      return { next, what: "Paid back", before: `${signedMoney(payment.amount)} from ${payment.name}`, after: pieces, entityId: payment.id, rowId: payment.id, loose: flagged.loose };
    }
    case "paidAnotherWay": {
      const person = ledger.people.find((p) => p.id === change.person && p.id !== ME);
      if (!person) return "That person isn't here";
      if (!isLocalDate(change.date)) return "Pick a real date";
      const problem = howProblem(change.how, change.note);
      if (problem) return problem;
      const existing = change.id === undefined ? undefined : state.cashPayments.find((c) => c.id === change.id);
      if (change.id !== undefined && !existing) return "That payment isn't here";
      if (existing && existing.person !== person.id) return "A payment stays with its person: remove it and add a new one";
      for (const share of change.shares ?? []) {
        const known = knownShare(state, share);
        if (known) return known;
      }
      const id = existing?.id ?? ctx.newId();
      const result = paidAnotherWay(ledger, id, person.id, change.amount, NEW_YORK, change.shares);
      if (!result.ok) return fail(result.error);
      const note = change.note?.trim();
      const record = { id, person: person.id, date: change.date, how: change.how.trim(), ...(note ? { note } : {}) };
      const cashPayments = existing ? state.cashPayments.map((c) => (c.id === id ? record : c)) : [...state.cashPayments, record];
      const settled = clearLooseFor({ ...state, cashPayments }, result.value.pieces.map((p) => p.share));
      const words = (amount: Cents, how: string) => `${paidHowWords(how)} ${money(amount)}`;
      const had = existing ? ledger.settlements.filter((x) => x.kind === "cash" && x.cashPaymentId === id).reduce((sum, x) => sum + x.amount, 0) : 0;
      return {
        next: withLedger(settled, result.value.ledger),
        what: existing ? "Payment changed" : "Paid back",
        before: existing ? words(had, existing.how) : "none",
        after: `${words(change.amount, record.how)} from ${person.name}`,
        entityId: id,
        loose: [],
      };
    }
    case "removeCashPayment": {
      const existing = state.cashPayments.find((c) => c.id === change.id);
      if (!existing) return "That payment isn't here";
      const mine = (x: Settlement) => x.kind === "cash" && x.cashPaymentId === existing.id;
      const amount = ledger.settlements.filter(mine).reduce((sum, x) => sum + x.amount, 0);
      const next = withLedger({ ...state, cashPayments: state.cashPayments.filter((c) => c.id !== existing.id) }, { ...ledger, settlements: ledger.settlements.filter((x) => !mine(x)) });
      return { next, what: "Payment removed", before: `${personName(state, existing.person)} paid ${money(amount)}`, after: "none", entityId: existing.id, loose: [] };
    }
    case "pairTransfer": {
      const hidden = editableRow(state, change.hiddenRowId);
      if (typeof hidden === "string") return hidden;
      const counted = editableRow(state, change.countedRowId);
      if (typeof counted === "string") return counted;
      if (hidden.id === counted.id) return "Pick two different rows";
      if (Math.abs(hidden.amount) !== Math.abs(counted.amount)) return "Those rows aren't the same amount";
      const paired = new Set([...Object.keys(state.pairs), ...Object.values(state.pairs)]);
      if (paired.has(hidden.id) || paired.has(counted.id)) return "One of those rows is paired already: unpair it first";
      // Rule 5 by hand: the same payment seen twice hides a copy and the other counts as what it is. Hiding a row
      // that counts behind one that doesn't (a Transfer) would count the money nowhere. (The sync pairs only by its
      // rules, which never hide a row you decided about.)
      // A Transfer is the one type that counts nowhere; every other type counts somewhere (spend, income, a payback).
      const counts = (t: RowType) => t !== "Transfer";
      if (ctx.who === "user" && hidden.amount * counted.amount > 0 && counts(effectiveLabels(ledger, hidden).type) && !counts(effectiveLabels(ledger, counted).type)) {
        return `${counted.name} is a transfer, so hiding ${hidden.name} behind it would count the money nowhere: pair them from ${counted.name}`;
      }
      // Money moving between your accounts (opposite ways) is a transfer on both sides;
      // the same payment seen twice (a Venmo and the bank row that funded it) hides only the bank row.
      // Each side the pair makes a Transfer remembers its labels from before (`pairedOver`), for unpairing to put back.
      const overWith = (s: TabState, id: RowId): { state: TabState; loose: Loose[] } => {
        const out = retypeRow(s, id, "Transfer");
        const written = out.state.ledger.labels[id];
        if (!written || s.pairedOver[id]) return out;
        return { ...out, state: { ...out.state, pairedOver: { ...out.state.pairedOver, [id]: { before: s.ledger.labels[id] ?? null, written } } } };
      };
      let retyped = overWith(state, hidden.id);
      const loose = [...retyped.loose];
      if (hidden.amount * counted.amount < 0) {
        retyped = overWith(retyped.state, counted.id);
        loose.push(...retyped.loose);
      }
      const next = { ...retyped.state, pairs: { ...retyped.state.pairs, [hidden.id]: counted.id } };
      return { next, what: "Same money", before: "counted on its own", after: `paired with ${counted.name} ${signedMoney(counted.amount)}`, entityId: hidden.id, rowId: hidden.id, loose };
    }
    case "unpair": {
      const countedId = state.pairs[change.hiddenRowId];
      if (!countedId || (change.askedOn !== undefined && change.askedOn !== countedId)) return "That row isn't paired";
      const pairs = { ...state.pairs };
      delete pairs[change.hiddenRowId];
      // Amounts you kept it at go with the pair.
      const pairKept = { ...state.pairKept };
      delete pairKept[change.hiddenRowId];
      // Both count by type again: a side the pair made a transfer goes back to what it was before Tab touched it.
      // And unpairing two live rows sticks: Tab never pairs these two again on its own (D7). A pair the bank took a
      // row out of (dropped, or replaced without its labels moving) says nothing about whether the rows were the same
      // money, so nothing is kept apart: the live side pairs again with the row that replaces it, and a dropped pending
      // row that posts later (its labels carried over) can pair again too (D12).
      const live = (id: RowId) => {
        const row = findRow(ledger, id);
        return row !== undefined && !row.removed;
      };
      let next: TabState = live(change.hiddenRowId) && live(countedId) ? keepApart({ ...state, pairs, pairKept }, change.hiddenRowId, countedId) : { ...state, pairs, pairKept };
      // A same-way pair made only its hidden row a Transfer: the other side it never labeled is left as it is.
      const hiddenRow = findRow(ledger, change.hiddenRowId);
      const countedRow = findRow(ledger, countedId);
      const sameWay = !!hiddenRow && !!countedRow && hiddenRow.amount * countedRow.amount > 0;
      for (const id of [change.hiddenRowId, countedId]) {
        const row = findRow(ledger, id);
        const own = next.ledger.labels[id];
        const over = next.pairedOver[id];
        if (over) next = { ...next, pairedOver: Object.fromEntries(Object.entries(next.pairedOver).filter(([k]) => k !== id)) };
        if (!row || !own || (sameWay && id === countedId)) continue;
        // Nothing but the pair's Transfer on it since: its labels from before come back exactly. Untouched before, it's
        // untouched again, as the bank sent it or as a payee rule answers it (never frozen as yours, whatever rule came or
        // went while it was paired). Not a refund's: the charge it pointed at may have changed since, so that goes below.
        if (over && deepEqual(own, over.written) && over.before?.refundOf === undefined) {
          const { [id]: _, ...others } = next.ledger.labels;
          next = withLedger(next, { ...next.ledger, labels: over.before ? { ...others, [id]: over.before } : others });
          continue;
        }
        // Yours (before the pair, or since): back to the type it reads as with no labels of its own, all else you set kept.
        if (own.type !== "Transfer") continue;
        const { [id]: _, ...others } = next.ledger.labels;
        next = retypeRow(next, id, effectiveLabels({ ...next.ledger, labels: others }, row).type).state;
      }
      return { next, what: "Unpaired", before: "paired", after: "both count by type", entityId: change.hiddenRowId, rowId: change.hiddenRowId, loose: [] };
    }
    case "keepPair": {
      const counted = state.pairs[change.hiddenRowId];
      if (!counted || (change.askedOn !== undefined && change.askedOn !== counted)) return "That row isn't paired";
      const question = Object.values(pairQuestions(state)).find((q) => q.hiddenRowId === change.hiddenRowId);
      if (!question) {
        const kept = state.pairKept[change.hiddenRowId];
        const same = kept && kept.hidden === change.amounts.hidden && kept.counted === change.amounts.counted;
        return same ? "You kept these two paired already" : "Those two are the same amount already";
      }
      // You kept it at the amounts you saw: if the bank changed one since, look again.
      if (question.hidden !== change.amounts.hidden || question.counted !== change.amounts.counted) return "The amounts changed since you looked: check them again";
      const hiddenRow = findRow(ledger, change.hiddenRowId);
      const countedRow = findRow(ledger, counted);
      if (question.dropped) return keepDropped(state, change.hiddenRowId, counted, question.dropped.rowId);
      const amounts = { hidden: question.hidden, counted: question.counted };
      const next = markReviewed({ ...state, pairKept: { ...state.pairKept, [change.hiddenRowId]: amounts } }, change.hiddenRowId);
      const words = `${hiddenRow?.name ?? "this row"} ${signedMoney(amounts.hidden)}, ${countedRow?.name ?? "its pair"} ${signedMoney(amounts.counted)}`;
      return { next, what: "Same money", before: `amounts differ: ${words}`, after: "kept paired", entityId: change.hiddenRowId, rowId: change.hiddenRowId, loose: [] };
    }
    case "turnPair": {
      if (ctx.who !== "sync") return "Only the bank sync turns a pair around";
      const turned = turnAround(state, change.hiddenRowId);
      if (typeof turned === "string") return turned;
      const { live, dropped } = turned;
      return {
        next: turned.next,
        what: "Counts instead",
        before: `${dropped.name} ${signedMoney(dropped.amount)}, dropped by the bank`,
        after: `${live.name} ${signedMoney(live.amount)}`,
        entityId: dropped.id,
        rowId: live.id,
        loose: turned.loose,
      };
    }
    case "dismissLoose": {
      const items = state.loose[change.rowId] ?? [];
      const at = items.findIndex((x) => deepEqual(x, change.item));
      if (at === -1) return "That's already handled";
      const rest = items.filter((_, i) => i !== at);
      const loose = { ...state.loose };
      if (rest.length) loose[change.rowId] = rest;
      else delete loose[change.rowId];
      const what = change.item.kind === "refund" ? "a refund whose charge changed" : `${refWords(state, change.item.share)} ${money(change.item.amount)}`;
      return { next: { ...state, loose }, what: "Handled", before: `came loose: ${what}`, after: "handled", entityId: change.rowId, rowId: change.rowId, loose: [] };
    }
    case "takeOffDropped": {
      const same = (x: Settlement) =>
        x.kind === change.settlement &&
        sameRef(x.share, change.share) &&
        (x.kind !== "link" || x.paymentRowId === change.paymentRowId) &&
        (x.kind !== "cash" || x.cashPaymentId === change.cashPaymentId);
      const found = ledger.settlements.find(same);
      if (!found) return "That's already handled";
      const dropped = droppedSettlements(ledger).find((x) => x === found);
      if (!dropped) return "That still counts: unlink it instead";
      const next = withLedger(state, { ...ledger, settlements: ledger.settlements.filter((x) => x !== found) });
      // In the history of the row still here (the payment, or for cash the purchase): where the flag was.
      const rowId = found.kind === "link" ? found.paymentRowId : "rowId" in found.share ? found.share.rowId : undefined;
      // In the words of the flag it answers (`droppedWords`).
      return { next, what: "Handled", before: droppedWords(state, dropped), after: "taken off", entityId: rowId ?? "", ...(rowId ? { rowId } : {}), loose: [] };
    }
    case "pickTie": {
      const row = editableRow(state, change.rowId);
      if (typeof row === "string") return row;
      const candidates = state.ties[row.id];
      if (!candidates) return "There's nothing to pick here";
      if (change.pick === null) {
        // Neither: it counts on its own, and Tab won't offer these matches again.
        const apart = candidates.reduce((s, other) => keepApart(s, row.id, other), state);
        const next = markReviewed(apart, row.id);
        return { next, what: "Same money", before: `${formatCount(candidates.length)} possible matches`, after: "neither: counts on its own", entityId: row.id, rowId: row.id, loose: [] };
      }
      const pick = change.pick;
      if (!candidates.includes(pick)) return "That isn't one of the matches";
      const match = possibleMatches(pairingInput(state)).find((m) => (m.hidden === row.id && m.counted === pick) || (m.hidden === pick && m.counted === row.id));
      if (!match) return "Those rows can't be paired anymore";
      const paired = plan(state, { kind: "pairTransfer", hiddenRowId: match.hidden, countedRowId: match.counted }, ctx);
      if (typeof paired === "string") return paired;
      const picked = findRow(ledger, pick);
      const after = picked ? `paired with ${picked.name} ${signedMoney(picked.amount)}` : paired.after;
      return { ...paired, next: markReviewed(paired.next, row.id), before: `${formatCount(candidates.length)} possible matches`, after, entityId: row.id, rowId: row.id };
    }
    case "createCategory": {
      const problem = nameProblem(change.name, activeCategories(state).map((c) => c.name));
      if (problem) return problem;
      if (change.parentId) {
        const parent = liveCategory(state, change.parentId);
        if (!parent || parent.parentId) return "Pick a top-level category to put it under";
      }
      const category: Category = { id: ctx.newId(), name: change.name.trim(), parentId: change.parentId, color: change.color, archived: false };
      return { next: { ...state, categories: [...state.categories, category] }, what: "New category", before: "none", after: category.name, entityId: category.id, loose: [] };
    }
    case "renameCategory":
    case "setParent":
    case "setColor":
    case "archiveCategory":
      return planCategoryEdit(state, change);
    case "mergeCategory":
      return planMerge(state, change);
    case "mapBankCategory": {
      const seen = change.name in state.bankMap || ledger.rows.some((r) => r.bankCategory === change.name || r.bankDetail === change.name);
      // The sync maps a bank category just before its first rows arrive (Venmo's fee lands in Fees, F5).
      if (!seen && ctx.who !== "sync") return "Tab hasn't seen that bank category";
      const problem = categoryProblem(state, change.categoryId);
      if (problem) return problem;
      const next = remapBank(state, { ...state.bankMap, [change.name]: change.categoryId });
      return { next, what: `Bank's ${bankWords(change.name)}`, before: categoryName(state, state.bankMap[change.name]), after: categoryName(state, change.categoryId), entityId: change.categoryId ?? ctx.newId(), loose: [] };
    }
    case "addDefaultCategories":
      return ctx.who === "sync" ? planDefaults(state, ctx) : "Only Tab adds its starting categories";
    case "backToAsIs":
      return ctx.who === "sync" ? planBackToAsIs(state, change.rowIds, ctx) : "Only Tab makes that change";
    case "createPerson": {
      if (change.owes) {
        const problem = balanceProblem(change.owes.amount, change.owes.date);
        if (problem) return problem;
      }
      const made = newPerson(state, change.name, ctx);
      if (typeof made === "string") return made;
      const { person } = made;
      const balance = change.owes ? { id: ctx.newId(), person: person.id, amount: change.owes.amount, date: change.owes.date } : null;
      const next = balance ? withLedger(made.state, { ...made.state.ledger, startingBalances: [...made.state.ledger.startingBalances, balance] }) : made.state;
      const after = balance ? `${person.name}, who owes ${money(balance.amount)} from before Tab` : person.name;
      return { next, what: "New person", before: "none", after, entityId: person.id, loose: [] };
    }
    case "forgetName": {
      const known = (ledger.senderNames ?? []).find((n) => sameName(n.name, change.name));
      if (!known) return "Tab doesn't know that name";
      const senderNames = (ledger.senderNames ?? []).filter((n) => n !== known);
      return { next: withLedger(state, { ...ledger, senderNames }), what: "Goes by", before: known.name, after: "none", entityId: known.person, loose: [] };
    }
    case "deletePerson": {
      const person = ledger.people.find((p) => p.id === change.id && p.id !== ME);
      if (!person) return "That person isn't here";
      const onARow = ledger.rows.some((r) => effectiveLabels(ledger, r).shares.some((x) => x.person === person.id));
      const balance = ledger.startingBalances.some((b) => b.person === person.id);
      const paid = state.cashPayments.some((c) => c.person === person.id);
      if (onARow || balance || paid) return `${person.name} is on a split, a starting balance or a payment: Tab keeps them so no history is lost`;
      // The names they went by go with them.
      const senderNames = (ledger.senderNames ?? []).filter((n) => n.person !== person.id);
      return { next: withLedger(state, { ...ledger, people: ledger.people.filter((p) => p.id !== person.id), senderNames }), what: "Removed", before: person.name, after: "none", entityId: person.id, loose: [] };
    }
    case "renamePerson": {
      const person = ledger.people.find((p) => p.id === change.id);
      if (!person) return "That person isn't here";
      const problem = nameProblem(change.name, ledger.people.filter((p) => p.id !== person.id).map((p) => p.name));
      if (problem) return problem;
      const people = ledger.people.map((p) => (p.id === person.id ? { ...p, name: change.name.trim() } : p));
      return { next: withLedger(state, ownName({ ...ledger, people }, change.name)), what: "Renamed", before: person.name, after: change.name.trim(), entityId: person.id, loose: [] };
    }
    case "setVenmoHandle": {
      const person = ledger.people.find((p) => p.id === change.id && p.id !== ME);
      if (!person) return "That person isn't here";
      const handle = change.handle.trim() === "" ? undefined : venmoUsername(change.handle);
      if (handle === null) return "A Venmo username is 5 to 30 letters, numbers, - or _";
      if (handle === person.venmoHandle) return "That's their Venmo username already";
      const { venmoHandle: _, ...rest } = person;
      const people = ledger.people.map((p) => (p.id === person.id ? { ...rest, ...(handle ? { venmoHandle: handle } : {}) } : p));
      const at = (h: string | undefined) => (h ? `@${h}` : "none");
      return { next: { ...state, ledger: { ...ledger, people } }, what: "Venmo username", before: at(person.venmoHandle), after: at(handle), entityId: person.id, loose: [] };
    }
    case "setStartingBalance": {
      if (!ledger.people.some((p) => p.id === change.person)) return "That person isn't here";
      const problem = balanceProblem(change.amount, change.date);
      if (problem) return problem;
      const existing = change.id === undefined ? undefined : ledger.startingBalances.find((b) => b.id === change.id);
      if (change.id !== undefined && !existing) return "That starting balance isn't here";
      if (existing && existing.person !== change.person) return "A starting balance stays with its person: remove it and add a new one";
      const balance = { id: existing?.id ?? ctx.newId(), person: change.person, amount: change.amount, date: change.date };
      const startingBalances = existing
        ? ledger.startingBalances.map((b) => (b.id === balance.id ? balance : b))
        : [...ledger.startingBalances, balance];
      return {
        next: withLedger(state, { ...ledger, startingBalances }),
        what: sentence(OWED_BEFORE_TAB),
        before: existing ? `${personName(state, existing.person)} owed ${money(existing.amount)}` : "none",
        after: `${personName(state, balance.person)} owes ${money(balance.amount)}`,
        entityId: balance.id,
        loose: [],
      };
    }
    case "removeStartingBalance": {
      const existing = ledger.startingBalances.find((b) => b.id === change.id);
      if (!existing) return "That starting balance isn't here";
      const on = (s: Settlement) => "startingBalanceId" in s.share && s.share.startingBalanceId === existing.id;
      const next = withLedger(state, {
        ...ledger,
        startingBalances: ledger.startingBalances.filter((b) => b.id !== existing.id),
        settlements: ledger.settlements.filter((s) => !on(s)),
      });
      // Links that paid it come loose on their payments.
      const flagged = flagLoose(next, ledger.settlements.filter((s) => on(s) && s.kind === "link"));
      return { next: flagged.state, what: sentence(OWED_BEFORE_TAB), before: `${personName(state, existing.person)} owed ${money(existing.amount)}`, after: "none", entityId: existing.id, loose: flagged.loose };
    }
    case "makeRule":
    case "editRule":
    case "deleteRule":
    case "notThisTime":
      return planRule(state, change, ctx.newId);
    case "addRow":
    case "editRow":
    case "deleteRow":
      return planAddedRow(state, change, ctx);
    case "carryOver": {
      const from = findRow(ledger, change.fromRowId);
      if (!from) return "That row isn't here";
      const to = editableRow(state, change.toRowId);
      if (typeof to === "string") return to;
      if (from.id === to.id) return "Pick two different rows";
      // You can move labels only off a pending row the bank dropped (you picked which posted row it became);
      // the sync also moves them from an old version to the bank's new one.
      if (ctx.who !== "sync" && !(from.pending && from.removed)) return "Only a pending row the bank swapped out can hand its labels on";
      const carried = carryOver(ledger, from.id, to.id);
      if (!carried.ok) return fail(carried.error);
      const flagged = flagLoose(
        moveRowSlots(withLedger(state, carried.value.ledger), from.id, to.id),
        carried.value.loose,
        carried.value.looseRefunds.map((rowId) => ({ rowId, of: to.id })),
      );
      // The row it came from is the entry's own thing (`entityId`), the row it went to the row it's about (`rowId`): Undo
      // keeps exactly those two apart (`undoEntry`).
      return { next: flagged.state, what: "Carried over", before: splitWords(state, from.id), after: splitWords(flagged.state, to.id), entityId: from.id, rowId: to.id, loose: flagged.loose };
    }
  }
  return "Tab doesn't know that change";
}

function planCategoryEdit(state: TabState, change: Extract<Change, { kind: "renameCategory" | "setParent" | "setColor" | "archiveCategory" }>): Outcome {
  const category = liveCategory(state, change.id);
  if (!category) return "That category isn't here";
  const save = (next: Category, what: string, before: string, after: string): Planned => ({
    next: { ...state, categories: state.categories.map((c) => (c.id === next.id ? next : c)) },
    what,
    before,
    after,
    entityId: next.id,
    loose: [],
  });
  switch (change.kind) {
    case "renameCategory": {
      const problem = nameProblem(change.name, activeCategories(state).filter((c) => c.id !== category.id).map((c) => c.name));
      if (problem) return problem;
      return save({ ...category, name: change.name.trim() }, "Renamed", category.name, change.name.trim());
    }
    case "setParent": {
      if (change.parentId) {
        const parent = liveCategory(state, change.parentId);
        if (!parent || parent.id === category.id || parent.parentId) return "Pick a top-level category to put it under";
        if (activeCategories(state).some((c) => c.parentId === category.id)) return `${category.name} has categories under it, so it stays at the top`;
      }
      const where = (id: CategoryId | null) => (id ? categoryName(state, id) : "the top level");
      return save({ ...category, parentId: change.parentId }, `${category.name} sits under`, where(category.parentId), where(change.parentId));
    }
    case "setColor":
      return save({ ...category, color: change.color }, `${category.name}'s color`, category.color, change.color);
    case "archiveCategory":
      return planArchive(state, category, change);
  }
}

/**
 * Keep paired, when the pair's pending side never went through (D15): it's still the same money, so it stays paired
 * and Tab doesn't ask again (`pairKept` with `dropped`), the side still here the one that counts. A pair whose
 * counted side dropped is turned around by the sync the moment it sees the drop (`turnPair`); one it hasn't yet (from
 * before that rule) turns around here, in the same change. One history entry, one Undo.
 */
function keepDropped(state: TabState, hiddenId: RowId, countedId: RowId, droppedId: RowId): Outcome {
  const dropped = findRow(state.ledger, droppedId);
  const liveId = droppedId === hiddenId ? countedId : hiddenId;
  const live = findRow(state.ledger, liveId);
  if (!dropped || !live) return "That row isn't paired";
  // What the card answers is only whether it's the same money: it marks nothing reviewed, so who a payment was for
  // is still asked where you haven't said (the same whether or not the sync turned the pair around first).
  let next = state;
  let loose: Loose[] = [];
  let hidden = hiddenId;
  // Turned around first when it hasn't been (the sync turns it at the drop; this is for one from before that rule).
  if (droppedId === countedId) {
    const turned = turnAround(state, hiddenId);
    if (typeof turned === "string") return turned;
    next = turned.next;
    loose = turned.loose;
    hidden = droppedId;
  }
  const amounts = hidden === droppedId ? { hidden: dropped.amount, counted: live.amount } : { hidden: live.amount, counted: dropped.amount };
  next = { ...next, pairKept: { ...next.pairKept, [hidden]: { ...amounts, dropped: true } } };
  const before = `never went through: ${dropped.name} ${signedMoney(dropped.amount)}`;
  return { next, what: "Same money", before, after: `kept paired; ${live.name} counts`, entityId: hidden, rowId: liveId, loose };
}

/**
 * A pair whose counted side is a pending row the bank dropped, the hidden side still here, turned around (D15): the
 * dropped row hidden behind the live one, so the money counts once, never nowhere, from the sync that sees the drop
 * (`turnPair`) or Keep paired. Nothing about the pair is decided: it still waits for the posted row and asks after a week.
 *
 * The same payment seen twice (a Venmo and the bank row that funded it): the money counted as the dropped row, so what
 * it counted as moves to the live row, the way a pending row's labels move to its posted row (`carryOver`): its type,
 * category and split, and what settles its shares; what can't fit comes loose, flagged. The live row's own labels were
 * only the pair's (hidden, a transfer). Money between two of your accounts (opposite ways) is a transfer on both sides,
 * and stays one; a dropped row that was itself a transfer hands over a transfer, which changes no number. A posted row
 * already here that it could have become is asked about by the pending pick (E4), both counting, marked, until you
 * pick. Refused, in words, when the live row has links or refunds of its own.
 */
function turnAround(state: TabState, hiddenId: RowId): { next: TabState; loose: Loose[]; live: Row; dropped: Row } | string {
  const ledger = state.ledger;
  const droppedId = state.pairs[hiddenId];
  const live = findRow(ledger, hiddenId);
  const dropped = droppedId ? findRow(ledger, droppedId) : undefined;
  if (!live || !dropped || live.removed || !dropped.removed || !dropped.pending) return "That pair isn't waiting on a row the bank dropped";
  const pairs = { ...state.pairs };
  delete pairs[hiddenId];
  pairs[dropped.id] = live.id;
  const pairKept = { ...state.pairKept };
  delete pairKept[hiddenId];
  let next: TabState = { ...state, pairs, pairKept };
  const loose: Loose[] = [];
  let reviewed = true;
  if (live.amount * dropped.amount > 0) {
    const { [live.id]: _hiddenLabels, ...others } = ledger.labels;
    const carried = carryOver({ ...ledger, labels: { ...others, [dropped.id]: effectiveLabels(ledger, dropped) } }, dropped.id, live.id);
    if (!carried.ok) return `${live.name} has links or refunds of its own, so ${dropped.name}'s split can't move to it: pick Not the same money`;
    const flagged = flagLoose(
      withLedger(next, carried.value.ledger),
      carried.value.loose,
      carried.value.looseRefunds.map((rowId) => ({ rowId, of: live.id })),
    );
    next = flagged.state;
    loose.push(...flagged.loose);
    // Its split is yours already only if you'd checked the dropped row; otherwise To review asks who it was for.
    reviewed = state.reviewed[dropped.id] === true;
  }
  // A hidden row is a transfer (as pairing one by hand makes it), so the pair still holds when the dropped row posts
  // later and its labels move to the posted row.
  const hidden = retypeRow(next, dropped.id, "Transfer");
  next = hidden.state;
  loose.push(...hidden.loose);
  const marks = { ...next.reviewed };
  if (reviewed) marks[live.id] = true;
  else delete marks[live.id];
  return { next: { ...next, reviewed: marks }, loose, live, dropped };
}

/** Whether a pair waiting on its dropped counted side can turn around (`turnAround`): if so, it must, never counting nowhere. */
export const turnsAround = (state: TabState, hiddenId: RowId): boolean => typeof turnAround(state, hiddenId) !== "string";

/**
 * `state` with these pairs (by hidden row), where one waits on its dropped counted side, turned around where it can be
 * (`turnAround`), as the sync does; with what the turns let go of.
 */
export function turnWaiting(state: TabState, hiddenRows: Iterable<RowId>): { state: TabState; loose: Loose[] } {
  let next = state;
  const loose: Loose[] = [];
  for (const h of new Set(hiddenRows)) {
    const counted = findRow(next.ledger, next.pairs[h] ?? "");
    const hidden = findRow(next.ledger, h);
    if (!counted?.removed || !counted.pending || !hidden || hidden.removed) continue;
    const turned = turnAround(next, h);
    if (typeof turned === "string") continue;
    next = turned.next;
    loose.push(...turned.loose);
  }
  return { state: next, loose };
}

/**
 * New rows take their category from the bank map; rows already here keep
 * theirs: an untouched row whose category the new map would move keeps the
 * one it landed in (`landed`), so remapping never rewrites the past. Nothing
 * of yours is written on it: it stays as the bank labeled it, and its type
 * is still the one the bank's words give it (`asIsType`), now and later.
 */
function remapBank(state: TabState, bankMap: TabState["bankMap"]): TabState {
  const moved = withBankMap(state, bankMap);
  const landed = { ...state.landed };
  for (const [i, row] of state.ledger.rows.entries()) {
    if (!changedByYou(state.ledger, row) && moved.ledger.rows[i]?.bankCategoryId !== row.bankCategoryId) landed[row.id] = row.bankCategoryId;
  }
  return withLanded(moved, landed);
}

/**
 * Rows whose only labels are the ones a remap wrote back when remaps wrote labels: each goes back to as is, in the
 * category it's in (kept where it landed when the bank's map puts it elsewhere now). Only labels exactly as a remap
 * wrote them come off (just you, even, nothing refunded, linked or settled on or through it); any other row is left
 * as it is. Nothing of yours is on these rows (the server picks them from your history, `remapOnly`), so only what
 * counted by a frozen type moves: the row's type is the bank's again.
 */
function planBackToAsIs(state: TabState, rowIds: readonly RowId[], ctx: PlanContext): Outcome {
  const ledger = state.ledger;
  const labels = { ...ledger.labels };
  const landed = { ...state.landed };
  const through = new Set(ledger.settlements.flatMap((s) => [...("rowId" in s.share ? [s.share.rowId] : []), ...(s.kind === "link" ? [s.paymentRowId] : [])]));
  const refunded = new Set(Object.values(ledger.labels).flatMap((l) => (l.refundOf ? [l.refundOf] : [])));
  const rowsById = new Map(ledger.rows.map((r) => [r.id, r]));
  let moved = 0;
  for (const id of new Set(rowIds)) {
    const row = rowsById.get(id);
    const l = labels[id];
    if (!row || !l) continue;
    const asWritten = l.mode === "even" && l.shares.length === 1 && l.shares[0]?.person === ME && l.shares[0].amount === row.amount && l.shares[0].madeBy === undefined;
    if (!asWritten || l.refundOf !== undefined || l.restIsIncome || l.toConfirm || through.has(id) || refunded.has(id)) continue;
    delete labels[id];
    if (l.categoryId === bankCategoryOf(state.bankMap, row)) delete landed[id];
    else landed[id] = l.categoryId;
    moved++;
  }
  if (moved === 0) return "Nothing to put back as the bank labeled it";
  const next = withLanded(withLedger(state, { ...ledger, labels }), landed);
  return {
    next,
    what: "As the bank labeled it",
    before: `${formatCount(moved)} ${moved === 1 ? "payment" : "payments"} with a type a category change wrote`,
    after: "same categories; the type is the bank's",
    entityId: ctx.newId(),
    loose: [],
  };
}

/**
 * Archive a category, or bring it back. A top-level one goes with the
 * categories under it, both ways (a live category under an archived one
 * would be in no list to find). Archiving also moves every bank category
 * that lands in them to `bankTo` (unless you pick one, the category it sits
 * under, else No category: `archiveLandsIn`), in the
 * same change, so new rows never land in an archived category; rows already
 * here keep theirs. Bringing it back leaves the bank map as it is.
 */
function planArchive(state: TabState, category: Category, change: Extract<Change, { kind: "archiveCategory" }>): Outcome {
  if (!change.archived && category.parentId) {
    const parent = liveCategory(state, category.parentId);
    if (parent?.archived) return `${category.name} sits under ${parent.name}: bring back ${parent.name} instead`;
  }
  const group = new Set([category.id, ...activeCategories(state).filter((c) => c.parentId === category.id).map((c) => c.id)]);
  const categories = state.categories.map((c) => (group.has(c.id) ? { ...c, archived: change.archived } : c));
  const what = change.archived ? "Archived" : "Brought back";
  if (!change.archived) return { next: { ...state, categories }, what, before: category.name, after: category.name, entityId: category.id, loose: [] };
  const bankTo = change.bankTo === undefined ? archiveLandsIn(state, category) : change.bankTo;
  if (bankTo) {
    const target = liveCategory(state, bankTo);
    if (!target) return "That category isn't here";
    if (group.has(bankTo)) return `Pick a category outside ${category.name} for the bank's to land in`;
    if (target.archived) return `${target.name} is archived: bring it back to use it`;
  }
  const moving = Object.entries(state.bankMap).filter(([, id]) => id !== null && group.has(id));
  if (moving.length === 0) return { next: { ...state, categories }, what, before: category.name, after: category.name, entityId: category.id, loose: [] };
  const bankMap = { ...state.bankMap, ...Object.fromEntries(moving.map(([name]) => [name, bankTo])) };
  const next = remapBank({ ...state, categories }, bankMap);
  const after = `${category.name}; the bank's ${moving.length === 1 ? bankWords(moving[0]![0]) : `${formatCount(moving.length)} categories`} now ${moving.length === 1 ? "lands" : "land"} in ${categoryName(state, bankTo)}`;
  return { next, what, before: category.name, after, entityId: category.id, loose: [] };
}

/**
 * Tab's starting categories (default-categories.ts), and where the bank's
 * land in them. Never over anything of yours: a category you already have by
 * that name is used as it is (one you archived gets nothing mapped to it, nor
 * anything put under it), and a bank category you or Tab already mapped stays
 * as it is, along with every finer one under it (so a main category you mapped
 * keeps all its rows). Untouched rows take their new category from the map;
 * rows you labeled keep yours.
 */
function planDefaults(state: TabState, ctx: PlanContext): Outcome {
  const categories = [...state.categories];
  // A category's name → its id when rows may land in it (none: archived, or under one that is).
  const usable = new Map<string, CategoryId | null>();
  let made = 0;
  const findOrMake = (name: string, parent: Category | null, color: CategoryColor): Category | null => {
    const mine = categories.find((c) => !c.mergedInto && c.name.toLowerCase() === name.toLowerCase());
    if (mine) return mine;
    if (parent && (parent.archived || parent.parentId)) return null;
    const category: Category = { id: ctx.newId(), name, parentId: parent?.id ?? null, color, archived: false };
    categories.push(category);
    made++;
    return category;
  };
  for (const d of DEFAULT_CATEGORIES) {
    const parent = findOrMake(d.name, null, d.color);
    usable.set(d.name, parent && !parent.archived ? parent.id : null);
    for (const child of d.children ?? []) {
      const c = parent ? findOrMake(child, parent, d.color) : null;
      usable.set(child, c && !c.archived ? c.id : null);
    }
  }
  const bankMap = { ...state.bankMap };
  let mapped = 0;
  for (const [words, name] of Object.entries(DEFAULT_BANK_MAP)) {
    const main = mainOf(words);
    if (words in state.bankMap || (main !== null && main in state.bankMap)) continue;
    const id = name === null ? null : (usable.get(name) ?? null);
    if (name !== null && id === null) continue;
    bankMap[words] = id;
    mapped++;
  }
  const next = withBankMap({ ...state, categories }, bankMap);
  return { next, what: "Starting categories", before: "none", after: `${formatCount(made)} categories, ${formatCount(mapped)} from your bank`, entityId: ctx.newId(), loose: [] };
}

/** Merge one category into another: its rows, bank mappings and children move; it's gone from every list. */
function planMerge(state: TabState, change: Extract<Change, { kind: "mergeCategory" }>): Outcome {
  const ledger = state.ledger;
  const from = liveCategory(state, change.from);
  const into = liveCategory(state, change.into);
  if (!from || !into) return "That category isn't here";
  if (from.id === into.id) return "Pick a different category to merge into";
  if (into.parentId === from.id) return `${into.name} sits under ${from.name}; move it out first`;
  if (into.archived) return `${into.name} is archived: bring it back to merge into it`;
  // Rows you labeled move by their labels. A row as the bank labeled it moves with the bank's map below (its
  // category is worked out from the map: `withBankMap`), so it stays as is: nothing of yours is written on it.
  const labels = Object.fromEntries(Object.entries(ledger.labels).map(([id, l]) => [id, l.categoryId === from.id ? { ...l, categoryId: into.id } : l]));
  const bankMap = Object.fromEntries(Object.entries(state.bankMap).map(([name, id]) => [name, id === from.id ? into.id : id]));
  // A row kept where it landed (`landed`) moves the same way, still as is.
  const landed = Object.fromEntries(Object.entries(state.landed).map(([rowId, id]) => [rowId, id === from.id ? into.id : id]));
  const newParent = into.parentId ? null : into.id;
  const categories = state.categories.map((c) => {
    if (c.id === from.id) return { ...c, mergedInto: into.id };
    if (!c.mergedInto && c.parentId === from.id) return { ...c, parentId: newParent };
    return c;
  });
  // A rule that sets the category sets the one it's merged into.
  const rules = ledger.rules?.map((r) => (r.categoryId === from.id ? { ...r, categoryId: into.id } : r));
  const mapped = withBankMap({ ...state, categories, landed }, bankMap);
  const next = withLedger(mapped, { ...mapped.ledger, labels, ...(rules ? { rules } : {}) });
  return { next, what: "Merged", before: from.name, after: into.name, entityId: from.id, loose: [] };
}
