/**
 * What the Split, Link, share and People screens show, read off a state with
 * @tab/ledger's money math. Pure: no clock, no I/O. The server builds these
 * (for a page, or for a preview of a change you haven't saved), so the
 * screens never do money math of their own.
 */
import {
  canPayBack,
  daysBetween,
  droppedSettlements,
  effectiveLabels,
  findRow,
  leftOnPayment,
  localDate,
  madeShare,
  ME,
  NEW_YORK,
  openOn,
  openSharesOf,
  owedOn,
  owedToYou,
  pairSides,
  personCard,
  purchaseDate,
  sameRef,
  scanLedger,
  senderOf,
  settlementCounts,
  splitOrder,
  withMoneyLeft,
  indexLedger,
  type LedgerIndex,
  type Cents,
  type LocalDate,
  type PersonCard,
  type PersonId,
  type RowId,
  type RowType,
  type Settlement,
  type ShareRef,
  type SplitMode,
} from "@tab/ledger";

import { inSplitOrder } from "../people";

import type { Change } from "./changes";
import { typesFor } from "@tab/ledger";
import { pairOf } from "./retype";
import { droppedWords, personName, purchaseWords } from "./plan-parts";
import { accountWords, settlementKey, type CashPayment, type Loose, type SourceRow, type TabState } from "./state";
import { money, OWED_BEFORE_TAB, owedBeforeTab, sentence } from "./words";

/** A row in one line: enough to name it on any screen. */
export interface RowLine {
  id: RowId;
  name: string;
  /** Signed like the bank's row: money out is negative. */
  amount: Cents;
  date: LocalDate;
  account: string;
  pending: boolean;
  type: RowType;
  /** The types it can have (`typesFor`, the write path's one list): what a sheet may offer to make it. */
  types: RowType[];
  /** The merchant's logo, when the bank sent one (https only, read by loadState). */
  logoUrl?: string;
  /** What the sender wrote on it (a Venmo's note), as sent. */
  note?: string;
}

/** How a share was settled, one piece at a time. */
export type SettlementLine =
  /** `made`: this payment's payback made the share (`Share.madeBy`), so unlinking it asks whether they were in it. */
  | { kind: "link"; amount: Cents; payment: RowLine; made: boolean }
  /** `paidBy`: a piece of a payment another way (how they paid, and that payment's id), changed on the person's page. */
  | { kind: "cash"; amount: Cents; paidBy?: { id: string; how: string } }
  | { kind: "onMe"; amount: Cents };

/** One person's share of a row, with what's settled on it. Amounts are positive cents. */
export interface ShareLine {
  person: PersonId;
  name: string;
  /** Their part of the row. */
  amount: Cents;
  /** What they owe you for it (0 for you, and for rows that aren't spending). */
  owed: Cents;
  /** What's still open of that. */
  open: Cents;
  settled: SettlementLine[];
}

/** Something that came loose, in words a screen can show, with where to fix it. */
export interface LooseLine {
  kind: Loose["kind"];
  /** "Jordan Lee's $21.60 payback is no longer linked". */
  words: string;
  /** What it did to the numbers, and what to do: a flag the write path left changes no total; one the bank's drop made already has. */
  note: string;
  /** Through a row the bank dropped (`droppedLines`): once handled, it can't be put back (the write path refuses a settlement through a dropped row), so no Undo is offered. */
  dropped?: true;
  /**
   * Where to relink it (a link that came loose): the payment's Link sheet while
   * it can still pay shares back, or else the share's own sheet, to link other money.
   */
  relink?: string | undefined;
  /**
   * Which flag this is, unique among a screen's flags (two can read the same: two $30.00 Zelles on one dropped
   * dinner): what a list keys it by, never its words.
   */
  key: string;
  /** The row the flag sits on, and the flag itself. */
  rowId: RowId;
  item: Loose;
  /**
   * What "It's handled" saves: for a flag the write path left (`state.loose`), answering just this one
   * (`dismissLoose`); for a payback through a row the bank dropped (`droppedSettlements`), taking it off, which
   * changes no number (it already counts nowhere). None where it's taken off elsewhere (a piece of a payment
   * another way: on the person's page).
   */
  handled?: Change;
}

export interface RowSheet {
  row: RowLine;
  mode: SplitMode;
  /** A refund is split the way its charge is; it can't be split on its own. */
  refundOf: RowId | null;
  shares: ShareLine[];
  /** Your share, positive cents. */
  yourShare: Cents;
  /** What the others still owe you on this row. */
  owedOnRow: Cents;
  /** Money in: what isn't linked yet ("$X left"); null on money out. */
  left: Cents | null;
  /** Money in that can pay shares back (`canPayBack`, and not paired as the same money): a transfer from before your start date can, by hand. */
  canPayBack: boolean;
  restIsIncome: boolean;
  /** Money in: the shares it's linked to (`made`: its payback made that share). */
  linkedTo: { share: ShareRef; name: string; what: string; amount: Cents; made: boolean }[];
  /** What came loose from this row (or from a share on it) and waits for you. */
  loose: LooseLine[];
}

export function rowLine(state: TabState, row: SourceRow): RowLine {
  return {
    id: row.id,
    name: row.name,
    amount: row.amount,
    date: purchaseDate(row, NEW_YORK),
    account: accountWords(state.accounts.find((a) => a.id === row.accountId), row),
    pending: row.pending,
    type: effectiveLabels(state.ledger, row).type,
    types: typesFor(row),
    ...(row.logoUrl ? { logoUrl: row.logoUrl } : {}),
    ...(row.venmoNote ? { note: row.venmoNote } : {}),
  };
}

function settlementLines(state: TabState, share: ShareRef): SettlementLine[] {
  // What counts only (`settlementCounts`): a payback through a row the bank dropped is a flag (`droppedLines`), not a line.
  return state.ledger.settlements
    .filter((s) => sameRef(s.share, share) && settlementCounts(s, (id) => findRow(state.ledger, id)))
    .flatMap((s): SettlementLine[] => {
      if (s.kind === "cash" && s.cashPaymentId) {
        const paid = state.cashPayments.find((c) => c.id === s.cashPaymentId);
        return [{ kind: "cash", amount: s.amount, ...(paid ? { paidBy: { id: paid.id, how: paid.how } } : {}) }];
      }
      if (s.kind !== "link") return [{ kind: s.kind, amount: s.amount }];
      const payment = findRow(state.ledger, s.paymentRowId);
      return payment ? [{ kind: "link", amount: s.amount, payment: rowLine(state, payment as SourceRow), made: madeShare(state.ledger, s.paymentRowId, s.share) }] : [];
    });
}

/**
 * What a share is, in a few words: the purchase it's part of ("Ticketmaster", "your $30.00 Venmo to Jordan Lee"), or
 * what someone owed before Tab, the word list's one name for it: a label on its own ("What Alex owed before Tab"),
 * or `inSentence`, the words inside a line ("for what Alex owed before Tab"; `sentence` of it is the label).
 */
export function shareWhat(state: TabState, share: ShareRef, at: LedgerIndex = scanLedger(state.ledger), { inSentence = false } = {}): string {
  if ("startingBalanceId" in share) {
    const b = state.ledger.startingBalances.find((x) => x.id === share.startingBalanceId);
    const p = b && state.ledger.people.find((x) => x.id === b.person);
    const words = p ? owedBeforeTab(p.name.split(" ")[0] || p.name) : OWED_BEFORE_TAB;
    return inSentence ? words : sentence(words);
  }
  const row = at.row(share.rowId);
  // Not here any more: a payment you added that was deleted.
  return row ? purchaseWords(state, row) : "a payment that's gone";
}

export { purchaseWords } from "./plan-parts";

const LEFT_NOTE = "No total changes on its own: relink it, or say it's handled.";
const DROPPED_NOTE = "It counts nowhere now: relink it, or say it's handled.";

function looseWords(state: TabState, item: Loose, rowId: RowId): Omit<LooseLine, "item" | "note" | "key"> {
  if (item.kind === "refund") {
    const of = findRow(state.ledger, item.of);
    return { kind: "refund", rowId, words: `The charge this refunds${of ? ` (${of.name})` : ""} changed: check the refund` };
  }
  const who = "rowId" in item.share ? personName(state, item.share.person) : "Someone";
  const what = shareWhat(state, item.share, undefined, { inSentence: true });
  if (item.kind === "link" && "rowId" in item.share && !findRow(state.ledger, item.share.rowId)) {
    return { kind: "link", rowId, words: `${who}'s ${money(item.amount)} payback is no longer linked: the payment it paid for was deleted` };
  }
  // The payment itself stopped being a payback (a new type, a refund): say that, not that the share changed.
  const payment = findRow(state.ledger, rowId);
  const paymentType = payment ? effectiveLabels(state.ledger, payment).type : undefined;
  if (item.kind === "link" && payment && payment.amount > 0 && paymentType !== "Payback") {
    return { kind: "link", rowId, words: `${who}'s ${money(item.amount)} payback is no longer linked (${what}): this payment is ${paymentType === "Transfer" ? "a transfer" : paymentType === "Refund" ? "a refund" : paymentType} now` };
  }
  if (item.kind === "link") {
    return { kind: "link", rowId, words: `${who}'s ${money(item.amount)} payback is no longer linked: the share it paid (${what}) changed` };
  }
  const how = item.kind === "cash" ? "paid in cash" : "on you";
  return { kind: item.kind, rowId, words: `${who}'s ${money(item.amount)} ${how} came off: their share of ${what} changed` };
}

/**
 * Paybacks through a row the bank dropped (`droppedSettlements`), as flags: they count nowhere now, so what they
 * paid is open again and what they linked is "$X left" again, and each says what to relink. `on` keeps the ones
 * about that row (the payment still here, or the purchase still here); without it, every one.
 */
export function droppedLines(state: TabState, on?: (s: Settlement) => boolean): LooseLine[] {
  const ledger = state.ledger;
  return droppedSettlements(ledger)
    .filter((s) => on?.(s) ?? true)
    .map((s): LooseLine => {
      const words = droppedWords(state, s);
      const item: Loose = { kind: s.kind === "link" ? "link" : "cash", share: s.share, amount: s.amount };
      if (s.kind === "link") {
        // The flag sits on the side still here: the payment (the purchase was dropped), or else the purchase.
        const shareRow = "rowId" in s.share ? findRow(ledger, s.share.rowId) : undefined;
        const rowId = shareRow?.removed || !("rowId" in s.share) ? s.paymentRowId : s.share.rowId;
        return { kind: "link", key: `dropped|${settlementKey(s)}`, words, note: DROPPED_NOTE, dropped: true, rowId, item, relink: relinkPath(state, s.paymentRowId, s.share), handled: takeOff(s) };
      }
      const rowId = "rowId" in s.share ? s.share.rowId : "";
      return { kind: "cash", key: `dropped|${settlementKey(s)}`, words, note: DROPPED_NOTE, dropped: true, rowId, item, handled: takeOff(s) };
    });
}

/**
 * A row's links as its own screen lists them, by the one definition (`settlementCounts`): what money in pays back,
 * and what paid back a purchase's shares, only while they count; and, flagged, those through a row the bank dropped.
 */
export function rowLinks(state: TabState, rowId: RowId): { fromThis: LinkSettlement[]; toThis: LinkSettlement[]; dropped: LooseLine[] } {
  const ledger = state.ledger;
  const counting = (s: Settlement): s is LinkSettlement => s.kind === "link" && settlementCounts(s, (id) => findRow(ledger, id));
  const links = ledger.settlements.filter(counting);
  return {
    fromThis: links.filter((s) => s.paymentRowId === rowId),
    toThis: links.filter((s) => "rowId" in s.share && s.share.rowId === rowId),
    dropped: droppedLines(state, (s) => s.kind === "link" && (s.paymentRowId === rowId || ("rowId" in s.share && s.share.rowId === rowId))),
  };
}
type LinkSettlement = Extract<Settlement, { kind: "link" }>;

/** "It's handled" on a payback through a row the bank dropped: exactly that settlement comes off (`takeOffDropped`). */
function takeOff(s: Exclude<Settlement, { kind: "onMe" }>): Change {
  return s.kind === "link"
    ? { kind: "takeOffDropped", settlement: "link", share: s.share, paymentRowId: s.paymentRowId }
    : { kind: "takeOffDropped", settlement: "cash", share: s.share, ...(s.cashPaymentId ? { cashPaymentId: s.cashPaymentId } : {}) };
}

/** Everything the Split and Link sheets show about one row. Null if it isn't yours (or isn't there). */
export function rowSheet(state: TabState, rowId: RowId): RowSheet | null {
  const ledger = state.ledger;
  const row = findRow(ledger, rowId) as SourceRow | undefined;
  if (!row) return null;
  const labels = effectiveLabels(ledger, row);
  const shares = labels.shares.map((s): ShareLine => {
    const ref: ShareRef = { rowId, person: s.person };
    return {
      person: s.person,
      name: s.person === ME ? "You" : personName(state, s.person),
      amount: Math.abs(s.amount),
      owed: Math.max(0, owedOn(ledger, ref)),
      open: Math.max(0, openOn(ledger, ref)),
      settled: settlementLines(state, ref),
    };
  });
  const isLinkFrom = (s: Settlement): s is Extract<Settlement, { kind: "link" }> => s.kind === "link" && s.paymentRowId === rowId;
  // Loose links are kept on the payment they came from; the purchase they left shows them too.
  const loose = [
    ...(state.loose[rowId] ?? []),
    ...Object.entries(state.loose).flatMap(([id, items]) =>
      id === rowId ? [] : items.filter((x) => x.kind === "link" && "rowId" in x.share && x.share.rowId === rowId),
    ),
  ];
  return {
    row: rowLine(state, row),
    mode: labels.mode,
    refundOf: labels.refundOf ?? null,
    shares,
    yourShare: Math.abs(labels.shares.find((s) => s.person === ME)?.amount ?? 0),
    owedOnRow: shares.reduce((total, s) => total + s.open, 0),
    left: row.amount > 0 ? leftOnPayment(ledger, rowId) : null,
    canPayBack: canPayBack(ledger, row) && !(rowId in state.pairs) && !Object.values(state.pairs).includes(rowId),
    restIsIncome: !!labels.restIsIncome,
    // What counts only: a link to a purchase the bank dropped is a flag (`droppedLines`), and its money "$X left".
    linkedTo: ledger.settlements.filter((s): s is Extract<Settlement, { kind: "link" }> => isLinkFrom(s) && settlementCounts(s, (id) => findRow(ledger, id))).map((s) => ({
      share: s.share,
      name: personName(state, startingPerson(state, s.share) ?? ""),
      what: shareWhat(state, s.share),
      amount: s.amount,
      made: madeShare(ledger, s.paymentRowId, s.share),
    })),
    loose: [
      ...loose.map((item, i) => {
        const on = paymentOfLoose(state, item) ?? rowId;
        const handled: Change = { kind: "dismissLoose", rowId: on, item };
        // The same flag can sit on a row twice (two links of one payment that came loose alike): the how-manieth.
        const same = loose.slice(0, i).filter((x) => paymentOfLoose(state, x) === paymentOfLoose(state, item) && JSON.stringify(x) === JSON.stringify(item)).length;
        const key = `loose|${on}|${JSON.stringify(item)}|${same}`;
        return { ...looseWords(state, item, on), key, note: LEFT_NOTE, item, handled, ...(item.kind === "link" ? { relink: relinkPath(state, on, item.share) } : {}) };
      }),
      // A payback through a row the bank dropped, on the side still here: from this payment, or on a share of this row.
      ...droppedLines(state, (s) => (s.kind === "link" && s.paymentRowId === rowId) || ("rowId" in s.share && s.share.rowId === rowId)),
    ],
  };
}

function startingPerson(state: TabState, ref: ShareRef): PersonId | undefined {
  return "startingBalanceId" in ref ? state.ledger.startingBalances.find((b) => b.id === ref.startingBalanceId)?.person : ref.person;
}

/** Where a loose link is relinked: from its payment, if that can still pay shares back; or on the share it left. */
function relinkPath(state: TabState, paymentRowId: RowId, share: ShareRef): string | undefined {
  const payment = findRow(state.ledger, paymentRowId);
  if (payment && canPayBack(state.ledger, payment) && !state.pairs[paymentRowId]) return `/activity/${paymentRowId}/link`;
  // Only to a share that's still there and still owed: otherwise there's nothing to relink, and "It's handled" clears the flag.
  return "rowId" in share && owedOn(state.ledger, share) > 0 ? `/activity/${share.rowId}/share/${share.person}` : undefined;
}

/** The payment a loose link is flagged on. */
function paymentOfLoose(state: TabState, item: Loose): RowId | undefined {
  return Object.entries(state.loose).find(([, items]) => items.includes(item))?.[0];
}

/** One open share, as the Link sheet lists it. */
export interface OpenShare {
  share: ShareRef;
  person: PersonId;
  name: string;
  what: string;
  date: LocalDate;
  /** Still open, positive cents. */
  open: Cents;
}

/** Everyone who owes you something, each with their open shares oldest first: what money in can be linked to. */
export function openShares(state: TabState): { person: PersonId; name: string; owes: Cents; shares: OpenShare[] }[] {
  const ledger = state.ledger;
  // One index for every lookup: a scan per share would read every row for each.
  const at = indexLedger(ledger);
  return ledger.people
    .filter((p) => p.id !== ME)
    .map((p) => {
      const shares = openSharesOf(ledger, p.id, NEW_YORK, at).map(
        (share): OpenShare => ({
          share,
          person: p.id,
          name: p.name,
          what: shareWhat(state, share, at),
          date: refDate(state, share, at),
          open: openOn(ledger, share, at),
        }),
      );
      return { person: p.id, name: p.name, owes: personCard(ledger, p.id, at).owesYou, shares };
    })
    .filter((p) => p.shares.length > 0);
}

function refDate(state: TabState, share: ShareRef, at: LedgerIndex = scanLedger(state.ledger)): LocalDate {
  if ("startingBalanceId" in share) return state.ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.date ?? "";
  const row = at.row(share.rowId);
  return row ? purchaseDate(row, NEW_YORK) : "";
}

/** A payment the share sheet and a person's Paid me back can link from, with what's left on it. */
export interface MoneyIn extends RowLine {
  left: Cents;
  /** Theirs: sent by this person as Tab knows them (their own name, or a name you told it they go by), or already linked to them. Listed first. */
  theirs: boolean;
  /** You said it's Income (a paycheck, interest, a gift): it can still pay someone back, but it's listed last. */
  income: boolean;
}

/**
 * Every payment that could pay this person back (`moneyInRows`), theirs first, each part newest first. Theirs is the
 * one rule Tab knows who sent money by (`senderOf`: exactly their name, or a name you told it they go by, never a
 * guess from part of a name), or a payment already linked to them. The rest follow, so a friend's payment for them
 * can still be picked, and money you said is Income last (two years of paychecks never bury the paybacks).
 */
export function moneyInFor(state: TabState, person: PersonId): MoneyIn[] {
  const ledger = state.ledger;
  // Theirs, then the rest, then Income (a stable sort: newest first within each).
  const group = (m: MoneyIn) => (m.theirs ? 0 : m.income ? 2 : 1);
  const at = scanLedger(ledger);
  return moneyInRows(state)
    .map((m): MoneyIn => {
      const row = at.row(m.id);
      const sent = !!row && senderOf(ledger, row) === person;
      const linked = ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === m.id && startingPerson(state, s.share) === person);
      return { ...m, theirs: sent || linked };
    })
    .sort((a, b) => group(a) - group(b));
}

/**
 * Every payment that could still pay someone back, newest first and nothing
 * else: money in that's a payback or income, not a transfer or refund, not
 * the hidden side of a pair, not dropped by the bank, with something left.
 */
export function moneyInRows(state: TabState): MoneyIn[] {
  const ledger = state.ledger;
  const hidden = new Set(Object.keys(state.pairs));
  return ledger.rows
    .filter((row) => !hidden.has(row.id) && canPayBack(ledger, row))
    .map((row): MoneyIn => ({ ...rowLine(state, row), left: leftOnPayment(ledger, row.id), theirs: false, income: effectiveLabels(ledger, row).type === "Income" }))
    .filter((m) => m.left > 0)
    .sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
}

/** Money in that isn't linked yet from someone Tab knows sent it: which person, and the payment as `MoneyIn`. */
export interface WaitingPayment extends MoneyIn {
  person: PersonId;
}

/**
 * Every payment waiting to be linked whose sender Tab already knows: a payback with "$X left" (`withMoneyLeft`, the
 * one definition Home's "Not linked yet" and Activity's Not linked use; a rest you kept as income isn't waiting) whose
 * sender is someone of yours (`senderOf`: a name you told it they go by, else their own exact name). Newest first,
 * nothing ranked or guessed: a payment from a name Tab doesn't know is in Not linked ("Who is this?"), never here.
 * What a person's page puts at its top (`waitingFrom`); To review holds the same payments as cards (`needsReview`).
 */
export function waitingPayments(state: TabState): WaitingPayment[] {
  const ledger = state.ledger;
  const at = indexLedger(ledger);
  return withMoneyLeft(ledger)
    .flatMap(({ rowId, left }): WaitingPayment[] => {
      const row = at.row(rowId) as SourceRow | undefined;
      const person = row ? senderOf(ledger, row) : null;
      return row && person ? [{ ...rowLine(state, row), left, theirs: true, income: false, person }] : [];
    })
    .sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
}

/** Money in from this person that isn't linked yet (`waitingPayments`): the top of their page ("isn't counted yet"). */
export function waitingFrom(state: TabState, person: PersonId): MoneyIn[] {
  return waitingPayments(state)
    .filter((m) => m.person === person)
    .map(({ person: _, ...m }) => m);
}

/**
 * What a person's waiting money adds up to, against what they owe you today (`owesYou`, which takes off only what's
 * linked): `total` of every waiting payment's "$X left", how many, and `over`, how much more than they owe it is
 * (0 when it isn't): money that can't all be linked to what they owe, so it's for purchases they weren't on yet, or income.
 * `notTakenOff`: what the line under what they owe says isn't taken off yet: all of it while they owe you something,
 * nothing when they don't (settled up, or you owe them: there's nothing for it to come off).
 */
export function waitingSum(waiting: readonly { left: Cents }[], owesYou: Cents): { total: Cents; count: number; over: Cents; notTakenOff: Cents } {
  const total = waiting.reduce((sum, m) => sum + m.left, 0);
  return { total, count: waiting.length, over: Math.max(0, total - Math.max(0, owesYou)), notTakenOff: owesYou > 0 ? total : 0 };
}

/** One share's own sheet: what it is, what's settled, and what's open. */
export interface ShareSheet {
  row: RowLine;
  share: ShareLine;
  /** Payments it could be linked from. */
  moneyIn: MoneyIn[];
}

export function shareSheet(state: TabState, rowId: RowId, person: PersonId): ShareSheet | null {
  const sheet = rowSheet(state, rowId);
  const share = sheet?.shares.find((s) => s.person === person);
  if (!sheet || !share || person === ME) return null;
  return { row: sheet.row, share, moneyIn: moneyInFor(state, person) };
}

/** One line of a person's history: a share of yours they owe, or how it was settled. */
export type PersonItem =
  | { kind: "share"; key: string; date: LocalDate; row: RowLine; amount: Cents; open: Cents }
  | { kind: "startingBalance"; key: string; date: LocalDate; amount: Cents; open: Cents }
  /** `made`: the payment's payback made the share it pays, so Unlink asks whether they were in it. */
  | { kind: "link"; key: string; date: LocalDate; payment: RowLine; what: string; amount: Cents; share: ShareRef; made: boolean }
  | { kind: "cash" | "onMe"; key: string; date: LocalDate; what: string; rowId: RowId | null; amount: Cents }
  /** A payback of theirs that came loose (its purchase changed: retyped, re-split, undone), with where to link it again. */
  | { kind: "loose"; key: string; date: LocalDate; words: string; relink?: string; amount: Cents }
  /** Paid back another way (cash, or how you said): one line however many shares it covered. */
  | { kind: "cashPayment"; key: string; date: LocalDate; payment: CashPayment; what: string[]; shares: ShareRef[]; amount: Cents };

export interface PersonSheet {
  person: PersonId;
  name: string;
  card: PersonCard;
  /** Newest first. */
  items: PersonItem[];
  /** The last settlement made with them (by when it was made, not the day the list shows): what last paid them down. */
  closedBy: { kind: "link"; paymentRowId: RowId } | { kind: "cash" | "onMe" } | null;
  /** Their open shares, oldest first: what a payment another way can cover. */
  open: OpenShare[];
  /** Nothing in Tab mentions them (no share, starting balance or payment), so removing them loses no history. */
  removable: boolean;
  /** Names they go by on payments ("Sam P"), remembered when you said who sent one: payments from these match them. */
  goesBy: string[];
  /** Their paybacks through a row the bank dropped (`droppedLines`): counted nowhere, each with what to relink. */
  dropped: LooseLine[];
}

/** A person's card (paid for them, paid back, on me, owes you today) and every share and payback with them, newest first. */
export function personSheet(state: TabState, person: PersonId): PersonSheet | null {
  const ledger = state.ledger;
  const p = ledger.people.find((x) => x.id === person);
  if (!p || person === ME) return null;
  const items: PersonItem[] = [];
  for (const row of ledger.rows) {
    if (row.removed) continue;
    const share = effectiveLabels(ledger, row).shares.find((s) => s.person === person);
    if (!share) continue;
    const ref: ShareRef = { rowId: row.id, person };
    const owed = owedOn(ledger, ref);
    if (owed === 0) continue;
    items.push({ kind: "share", key: `share:${row.id}`, date: purchaseDate(row, NEW_YORK), row: rowLine(state, row as SourceRow), amount: owed, open: openOn(ledger, ref) });
  }
  for (const b of ledger.startingBalances.filter((x) => x.person === person)) {
    items.push({ kind: "startingBalance", key: `balance:${b.id}`, date: b.date, amount: b.amount, open: openOn(ledger, { startingBalanceId: b.id }) });
  }
  const paidAnotherWay = new Map<string, Extract<PersonItem, { kind: "cashPayment" }>>();
  const at = indexLedger(ledger);
  // What counts (`settlementCounts`), as the card adds it up; a payback through a row the bank dropped is in `dropped`.
  const counting = (s: Settlement) => startingPerson(state, s.share) === person && settlementCounts(s, at.row);
  ledger.settlements.forEach((s, i) => {
    if (!counting(s)) return;
    // Said inside the page's lines ("for what Alex owed before Tab"); the All square list starts a line with it (`sentence`).
    const what = shareWhat(state, s.share, undefined, { inSentence: true });
    const payment = s.kind === "cash" && s.cashPaymentId ? state.cashPayments.find((c) => c.id === s.cashPaymentId) : undefined;
    if (payment) {
      const item = paidAnotherWay.get(payment.id);
      if (item) {
        item.amount += s.amount;
        item.what.push(what);
        item.shares.push(s.share);
      } else {
        const line = { kind: "cashPayment" as const, key: `cashPayment:${payment.id}`, date: payment.date, payment, what: [what], shares: [s.share], amount: s.amount };
        paidAnotherWay.set(payment.id, line);
        items.push(line);
      }
      return;
    }
    if (s.kind === "link") {
      const payment = findRow(ledger, s.paymentRowId) as SourceRow | undefined;
      if (payment) items.push({ kind: "link", key: `link:${i}`, date: purchaseDate(payment, NEW_YORK), payment: rowLine(state, payment), what, amount: s.amount, share: s.share, made: madeShare(ledger, s.paymentRowId, s.share) });
      return;
    }
    const rowId = "rowId" in s.share ? s.share.rowId : null;
    const at = state.settledAt[settlementKey(s)];
    items.push({ kind: s.kind, key: `${s.kind}:${i}`, date: at ? localDate(at, NEW_YORK) : refDate(state, s.share), what, rowId, amount: s.amount });
  });
  // What came loose from their paybacks: said here too, so a balance that changed under a payment is never unexplained.
  for (const [rowId, flags] of Object.entries(state.loose)) {
    const row = findRow(ledger, rowId) as SourceRow | undefined;
    flags.forEach((item, i) => {
      if (item.kind !== "link" || startingPerson(state, item.share) !== person) return;
      const relink = relinkPath(state, rowId, item.share);
      items.push({ kind: "loose", key: `loose:${rowId}:${i}`, date: row ? purchaseDate(row, NEW_YORK) : "", words: looseWords(state, item, rowId).words, amount: item.amount, ...(relink ? { relink } : {}) });
    });
  }
  // Newest first; on one day, what was paid back before what it paid.
  const rank = (item: PersonItem) => (item.kind === "share" || item.kind === "startingBalance" ? 1 : 0);
  items.sort((a, b) => (a.date === b.date ? rank(a) - rank(b) : a.date < b.date ? 1 : -1));
  // Settlements are kept in the order they were made (sortSettlements), so the last one of theirs is the newest.
  const last = ledger.settlements.filter(counting).at(-1);
  const closedBy = !last ? null : last.kind === "link" ? { kind: "link" as const, paymentRowId: last.paymentRowId } : { kind: last.kind };
  const onARow = ledger.rows.some((r) => effectiveLabels(ledger, r).shares.some((x) => x.person === person));
  const removable = !onARow && !ledger.startingBalances.some((b) => b.person === person) && !state.cashPayments.some((c) => c.person === person);
  const open = openShares(state).find((o) => o.person === person)?.shares ?? [];
  const goesBy = (ledger.senderNames ?? []).filter((n) => n.person === person).map((n) => n.name);
  const dropped = droppedLines(state, (s) => startingPerson(state, s.share) === person);
  return { person, name: p.name, card: personCard(ledger, person, at), items, closedBy, open, removable, goesBy, dropped };
}

/**
 * The Split sheet: the row's split, and everyone you could split it with in the review card's one order, most split
 * with first (`splitOrder`, `inSplitOrder`): the same faces in the same places as on any card, whatever the row.
 */
export function splitSheetFor(state: TabState, rowId: RowId): { sheet: RowSheet; people: { id: PersonId; name: string }[] } | null {
  const sheet = rowSheet(state, rowId);
  if (!sheet) return null;
  return { sheet, people: peopleInSplitOrder(state) };
}

/**
 * Your people (everyone but you) in the faces' one order, most split with first (`splitOrder`, `inSplitOrder`): what
 * a sheet the server reads lists them in (the Split sheet's faces, the Link sheet's "Who is this?"). On screen,
 * `useFaceOrder` is the same rule with To review's sitting on top.
 */
export function peopleInSplitOrder(state: TabState): { id: PersonId; name: string }[] {
  const people = state.ledger.people.filter((p) => p.id !== ME).map((p) => ({ id: p.id, name: p.name }));
  return inSplitOrder(people, splitOrder(state.ledger, NEW_YORK));
}

/**
 * The People list: one net number per person, owed to you as of today, and the total (Home's "Owed to you ·
 * today"). Everyone is listed, even someone you just added: `ever` says whether they've ever owed you anything,
 * so $0 reads "settled" for someone who paid you back and "nothing yet" for someone who never owed.
 */
export function peopleList(state: TabState): { total: Cents; people: { person: PersonId; name: string; owesYou: Cents; ever: boolean }[] } {
  const ledger = state.ledger;
  const owed = owedToYou(ledger);
  const ever = new Set<PersonId>();
  for (const b of ledger.startingBalances) ever.add(b.person);
  for (const row of ledger.rows) {
    for (const s of effectiveLabels(ledger, row).shares) if (s.person !== ME && !ever.has(s.person) && owedOn(ledger, { rowId: row.id, person: s.person }) > 0) ever.add(s.person);
  }
  // Most owed first, as Home lists who owes you, then by name.
  const people = ledger.people
    .filter((p) => p.id !== ME)
    .map((p) => ({ person: p.id, name: p.name, owesYou: owed.byPerson[p.id] ?? 0, ever: ever.has(p.id) }))
    .sort((a, b) => b.owesYou - a.owesYou || a.name.localeCompare(b.name));
  return { total: owed.total, people };
}

/** One piece a link would make: which share, and how much of the payment goes to it. */
export interface LinkPiece {
  share: ShareRef;
  name: string;
  what: string;
  amount: Cents;
  /** What stays open on the share after it. */
  open: Cents;
}

/** What a change would do, before you save it: the row as it would be, and the links it would add. */
export type Preview = { ok: true; changed: boolean; sheet: RowSheet | null; pieces: LinkPiece[] } | { ok: false; error: string };

/**
 * The preview of a planned change: the row it's about, read off the state it
 * would leave, and (for a link) each piece it adds to the payment.
 */
export function previewOf(before: TabState, after: TabState, rowId: RowId | undefined, changed: boolean): Preview {
  const sheet = rowId ? rowSheet(after, rowId) : null;
  const linked = (state: TabState, s: Settlement) =>
    state.ledger.settlements.find((x) => x.kind === "link" && s.kind === "link" && x.paymentRowId === s.paymentRowId && sameRef(x.share, s.share))?.amount ?? 0;
  const pieces = after.ledger.settlements
    .filter((s): s is Extract<Settlement, { kind: "link" }> => s.kind === "link" && s.paymentRowId === rowId)
    .map((s) => ({ s, added: s.amount - linked(before, s) }))
    .filter((x) => x.added !== 0)
    .map(
      ({ s, added }): LinkPiece => ({
        share: s.share,
        name: personName(after, startingPerson(after, s.share) ?? ""),
        what: shareWhat(after, s.share),
        amount: added,
        open: openOn(after.ledger, s.share),
      }),
    );
  return { ok: true, changed, sheet, pieces };
}

/** What someone owed you before Tab and still owes: a payback can pay it off too. */
export interface OpenBalance {
  id: string;
  person: PersonId;
  date: LocalDate;
  /** Still open, positive cents. */
  open: Cents;
}

/** Every starting balance with something still open, by person: what "What did Sean pay you back for?" offers first, for Sean. */
export function openBalances(state: TabState): OpenBalance[] {
  return state.ledger.startingBalances
    .map((b) => ({ id: b.id, person: b.person, date: b.date, open: openOn(state.ledger, { startingBalanceId: b.id }) }))
    .filter((b) => b.open > 0);
}


export const newestFirst = (a: RowLine, b: RowLine) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/**
 * "Same money as which row?": a row and every row it could be paired with by
 * hand, as a plain list, newest first: the same amount either way, within 10
 * days, not pending, not dropped by the bank and not in a pair already. Each
 * says which side the pair hides (`pairSides`, the rules' own way).
 */
export interface PairChoice {
  row: RowLine;
  hidden: RowId;
  counted: RowId;
}

export const PAIR_BY_HAND_DAYS = 10;

export interface PairChoices {
  row: RowLine;
  /** The row it's paired with now (then there's nothing to pick). */
  pairedWith: RowLine | null;
  choices: PairChoice[];
}

export function pairChoices(state: TabState, rowId: RowId): PairChoices | null {
  const ledger = state.ledger;
  const row = findRow(ledger, rowId) as SourceRow | undefined;
  if (!row || row.removed) return null;
  const paired = new Set([...Object.keys(state.pairs), ...Object.values(state.pairs)]);
  const pair = pairOf(state, row.id);
  const other = pair ? findRow(ledger, pair.other) : undefined;
  if (pair) return { row: rowLine(state, row), pairedWith: other ? rowLine(state, other as SourceRow) : null, choices: [] };
  // Paired by hand from a transfer, the copy of the same money (`pairSides` hides it): from anything else, nothing to pick.
  if (effectiveLabels(ledger, row).type !== "Transfer") return { row: rowLine(state, row), pairedWith: null, choices: [] };
  const day = purchaseDate(row, NEW_YORK);
  const choices = ledger.rows
    // A row you added is on no account: never the same money as one of yours (apply.ts refuses the pair).
    .filter((r) => r.id !== row.id && !r.removed && !r.added && !r.pending && !paired.has(r.id) && Math.abs(r.amount) === Math.abs(row.amount))
    .filter((r) => Math.abs(daysBetween(day, purchaseDate(r, NEW_YORK))) <= PAIR_BY_HAND_DAYS)
    .map((r): PairChoice => ({ row: rowLine(state, r as SourceRow), ...pairSides(row, r, state.accounts) }))
    .sort((a, b) => newestFirst(a.row, b.row));
  return { row: rowLine(state, row), pairedWith: null, choices };
}
