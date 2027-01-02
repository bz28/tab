/**
 * What the write path knows about one user, and the "slots" it changes.
 *
 * Rows are kept exactly as the bank sent them. Everything you decide sits on
 * top: labels (type, category, shares), settlements (links, paid in cash, on
 * me), review marks, notes, transfer pairs, categories, people and starting
 * balances. Each of those is a slot. A change is planned as a new state, the
 * slots that differ become its patches (before and after, exactly), and undo
 * writes the befores back.
 *
 * Pure: no clock, no I/O. The server (lib/server/labels) loads a state from
 * Postgres, runs `applyChange`, and writes the patches in one transaction.
 */
import type {
  Account,
  CategoryId,
  Cents,
  Instant,
  Labels,
  Ledger,
  LocalDate,
  PayeeRule,
  Person,
  PersonId,
  Row,
  RowId,
  SenderName,
  Settlement,
  ShareRef,
  StartingBalance,
} from "@tab/ledger";
import { nameKey } from "@tab/ledger";

export const categoryColors = ["blue", "purple", "green", "amber", "red", "pink", "teal", "gray"] as const;
export type CategoryColor = (typeof categoryColors)[number];

/** One of your categories. Nested at most one level: a parent has no parent. */
export interface Category {
  id: CategoryId;
  name: string;
  parentId: CategoryId | null;
  color: CategoryColor;
  /** Stays on old rows; gone from the picker. */
  archived: boolean;
  /** Merged into another category: its rows moved there, and it's gone from every list. */
  mergedInto?: CategoryId;
}

/** A row as the bank sent it, with the bank's own category words when it gave them. */
export interface SourceRow extends Row {
  /** The bank's main category words (Plaid's primary, e.g. FOOD_AND_DRINK); `bankDetail` has the finer ones. */
  bankCategory: string | null;
  /** Bought before your start date (7 days before you first connected): until you edit it, it's as the bank labeled it (`RowView.asBankLabeled`), and never in To review. */
  beforeTab: boolean;
  /** The merchant's logo the bank sent with the row (Plaid's logo_url), https only. Screens show it in place of an initial. */
  logoUrl?: string;
  /** A Venmo row's note ("pizza 🍕"), read out of the name Venmo sent (`venmoParty`); the name is then who it's with. */
  venmoNote?: string;
  /** When the bank dropped it (a removed bank row): how long a pair you made on it has waited for its posted row (D15). */
  removedAt?: Instant;
  /** A row you added yourself: how you paid, and `key`, the id every version of it shares (its first version's). */
  added?: { how: string; key: string };
}

/**
 * A row you added, as you entered it: what its `addedRow` slot holds. Editing
 * it stores the next version (a new row, the same `key`) and takes the old
 * one off; nothing you entered is ever overwritten.
 */
export interface AddedRow {
  key: string;
  /** Integer cents; money out is negative. */
  amount: Cents;
  date: LocalDate;
  name: string;
  /** "Cash", or your own words for how it was paid. */
  how: string;
}

/** A row you added, as the state holds it: the one shape `load.ts` reads it into and the `addedRow` slot writes. On no account; never pending, never before Tab. */
export function addedSourceRow(id: RowId, value: AddedRow): SourceRow {
  return {
    id,
    accountId: null,
    amount: value.amount,
    currency: "USD",
    name: value.name,
    postedDate: value.date,
    authorizedDate: value.date,
    pending: false,
    bankCategoryId: null,
    bankCategory: null,
    beforeTab: false,
    added: { how: value.how, key: value.key },
  };
}

/** The provider of a row you added: you. Its rows are on no account. */
export const ADDED_PROVIDER = "manual";

/** What a row you added says it's on: there's no account, only how you paid. */
export const ADDED_BY_YOU = "Added by you";

/**
 * Where a row's money was, in words, the one way every screen says it, for a row you added "Added by you · Cash" (how
 * you paid, in your words). An account is said in one of three forms:
 * - `name`: its name as the bank gives it ("Chase Sapphire Preferred");
 * - `withMask`: with its last four ("Chase Sapphire Preferred ··4821"), where the account itself is the subject;
 * - `short`: its bank, by the name people call it (`shortBank`: "Amex", not "American Express"), and last four
 *   ("Chase ··4821", "Amex ··1008"), the form every list uses, so the column stays narrow and two cards at one bank
 *   still read apart. An account with no last four is its name ("Venmo"); one whose bank isn't known keeps its name
 *   with its last four.
 */
export function accountWords(account: TabAccount | undefined, row: { added?: { how: string } | undefined }, form: "name" | "withMask" | "short" = "name"): string {
  if (row.added) return `${ADDED_BY_YOU} · ${row.added.how}`;
  if (!account) return form === "name" ? "" : "Unknown account";
  // Venmo has no card number a person knows (Accounts blanks its mask too): it's "Venmo", in every form, never "Venmo ··4442".
  if (!account.mask || form === "name" || account.kind === "venmo") return account.name;
  const bank = form === "short" && account.bank ? shortBank(account.bank) : null;
  return `${bank || account.name} ··${account.mask}`;
}

/**
 * The names people use for banks whose own name (as Plaid gives it) is long: "American Express" is "Amex". One
 * fixed list, matched on the whole name (any case, spaces trimmed), never a guess: a bank not on it keeps its name
 * ("Bank of America" fits a list's column as it is).
 */
const SHORT_BANKS: Record<string, string> = {
  "american express": "Amex",
  "citibank online": "Citi",
  "charles schwab": "Schwab",
  "navy federal credit union": "Navy Federal",
};

/** A bank as a list names it: its short name when it has one ("American Express" → "Amex"), else its name, trimmed. */
export function shortBank(bank: string): string {
  const name = bank.trim().replace(/\s+/g, " ");
  return SHORT_BANKS[name.toLowerCase()] ?? name;
}

/** What a row you added holds, or undefined for any other row (the bank's rows are never in a patch). */
export function addedRowOf(row: SourceRow | undefined): AddedRow | undefined {
  if (!row?.added) return undefined;
  return { key: row.added.key, amount: row.amount, date: row.postedDate, name: row.name, how: row.added.how };
}

/**
 * Something that came loose from a row and waits for you, so screens can
 * flag it: a settlement that no longer fit its share (on the payment it came
 * from, or on the purchase for cash and on-me), or a refund whose charge
 * changed (on the refund row).
 */
export type Loose =
  | { kind: "link"; share: ShareRef; amount: Cents }
  | { kind: "cash" | "onMe"; share: ShareRef; amount: Cents }
  | { kind: "refund"; of: RowId };

export type Who = "user" | "rule" | "sync";

/**
 * Someone paid you back off your accounts: cash, or another way you name. What it covers is its cash
 * settlements (tagged with its id, one per share); its amount is those added up, never stored (rule 4).
 */
export interface CashPayment {
  id: string;
  person: PersonId;
  /** The day they paid you. */
  date: LocalDate;
  /** "Cash", or your own words for how ("Apple Cash", "paid my rent share"). */
  how: string;
  note?: string;
}

/** One of your accounts, with the name of the bank its login is at (Plaid's institution name) when it's known. */
export interface TabAccount extends Account {
  bank?: string | null;
}

/** One of your people, with their Venmo username when you saved one (for Remind and "Request $X on Venmo"). */
export interface TabPerson extends Person {
  venmoHandle?: string;
}

export interface TabState {
  /** Your start date: 7 days before you first connected. Rows bought before it are "before Tab"; from it on, they go through To review. */
  startDate: LocalDate;
  ledger: Omit<Ledger, "rows" | "people"> & { rows: SourceRow[]; people: TabPerson[] };
  accounts: TabAccount[];
  categories: Category[];
  /** The bank's category words → yours (null: seen, not mapped). Untouched rows take their category from here. */
  bankMap: Record<string, CategoryId | null>;
  /**
   * Where the bank's words put a row you never labeled, kept when a remap or an archive moved the bank's map since
   * (row → your category, null: No category), so the past stays where it was (`remapBank`). It isn't a label: the row
   * is still as the bank labeled it (`changedByYou` is false), its type is still worked out from the bank's words
   * (`asIsType`), and it moves with the row to its next version. Only its category comes from here (`bankCategoryFor`).
   */
  landed: Record<RowId, CategoryId | null>;
  /** Rows you've checked (a card in To review, or any edit). */
  reviewed: Record<RowId, true>;
  notes: Record<RowId, string>;
  /** The same money in two places: hidden row → the row that counts. */
  pairs: Record<RowId, RowId>;
  /** Rows you said aren't the same money (you unpaired them, or picked "neither"): row → rows Tab never pairs it with on its own. Kept on both rows. */
  apart: Record<RowId, RowId[]>;
  /**
   * A pair whose two rows came to differ in amount that you said is still the same money (Keep paired): hidden row →
   * the two amounts you kept it at. Tab asks again if either changes (`pairChecks`). `dropped`: you kept it after its
   * pending side never went through (D15), so Tab doesn't ask that again.
   */
  pairKept: Record<RowId, PairKept>;
  /**
   * A row a pair made a Transfer: its labels before the pair (none: untouched) and the ones the pair wrote. Unpairing
   * puts the first back while the second are still there, so a pair never leaves its mark on a row: a row the bank sent
   * as is, or a payee rule answered, is that again, and your own labels are yours again as you left them.
   */
  pairedOver: Record<RowId, PairedOver>;
  /**
   * Two or more rows could be the same money as this one: row → its possible matches. Tab won't guess; you pick.
   * Derived, never stored or patched: always exactly what the pairing rules find on the rest of the state.
   */
  ties: Record<RowId, RowId[]>;
  loose: Record<RowId, Loose[]>;
  /** When each settlement was made (by `settlementKey`): it orders them, and newest come loose first. */
  settledAt: Record<string, Instant>;
  /** Payments another way (cash, other), each with its own day, how and note; their settlements carry their id. */
  cashPayments: CashPayment[];
}

/**
 * Which of your categories the bank's words put an untouched row in: the
 * mapping for its finer words (FOOD_AND_DRINK_COFFEE) when you have one,
 * else the one for its main category (FOOD_AND_DRINK). None: not mapped.
 */
export function bankCategoryOf(bankMap: TabState["bankMap"], row: Pick<SourceRow, "bankCategory" | "bankDetail">): CategoryId | null {
  if (row.bankDetail !== undefined && row.bankDetail in bankMap) return bankMap[row.bankDetail] ?? null;
  return row.bankCategory ? (bankMap[row.bankCategory] ?? null) : null;
}

/**
 * The category an untouched row is in (`SourceRow.bankCategoryId`, which `effectiveLabels` reads): where it landed, when
 * a remap since kept it there (`landed`), else where the bank's map puts its words now. The one definition: loading,
 * every remap and every patch read it, so no path works it out another way.
 */
export function bankCategoryFor(state: Pick<TabState, "bankMap" | "landed">, row: Pick<SourceRow, "id" | "bankCategory" | "bankDetail">): CategoryId | null {
  return row.id in state.landed ? (state.landed[row.id] ?? null) : bankCategoryOf(state.bankMap, row);
}

/** `state` with every row's bank category worked out again (`bankCategoryFor`: it's derived, never stored). */
function withBankCategories(state: TabState): TabState {
  let changed = false;
  const rows = state.ledger.rows.map((r) => {
    const bankCategoryId = bankCategoryFor(state, r);
    if (bankCategoryId === r.bankCategoryId) return r;
    changed = true;
    return { ...r, bankCategoryId };
  });
  return changed ? { ...state, ledger: { ...state.ledger, rows } } : state;
}

/** `state` with these bank mappings, every row's bank category worked out again from them. */
export const withBankMap = (state: TabState, bankMap: TabState["bankMap"]): TabState => withBankCategories({ ...state, bankMap });

/**
 * `state` with nothing kept (`landed`) on a row that has labels of its own: a row counts by its labels, so a kept
 * category under them would only hide a pointer at a category (one that could later go). Every change keeps it so;
 * undoing the labels puts what was kept back with them, from the same entry.
 */
export function withoutLandedUnderLabels(state: TabState): TabState {
  const under = Object.keys(state.landed).filter((id) => state.ledger.labels[id] !== undefined);
  if (under.length === 0) return state;
  const landed = { ...state.landed };
  for (const id of under) delete landed[id];
  return withLanded(state, landed);
}

/** `state` with these kept categories (`landed`), every row's bank category worked out again from them. */
export const withLanded = (state: TabState, landed: TabState["landed"]): TabState => withBankCategories({ ...state, landed });

/** What a pair put on one of its rows (`TabState.pairedOver`). */
export interface PairedOver {
  before: Labels | null;
  written: Labels;
}

/** A pair's two amounts, in cents, as the rows say: the hidden row's and the counted row's. */
export interface PairAmounts {
  hidden: Cents;
  counted: Cents;
}

/** What you kept a pair at (Keep paired): its two amounts, and whether you kept it after its pending side never went through (D15). */
export interface PairKept extends PairAmounts {
  dropped?: true;
}

/** One piece of state a change touches. */
export type Slot =
  /** A row you added (only those: a bank row is never in a slot). */
  | { k: "addedRow"; rowId: RowId }
  | { k: "labels"; rowId: RowId }
  | { k: "reviewed"; rowId: RowId }
  | { k: "note"; rowId: RowId }
  | { k: "pair"; rowId: RowId }
  | { k: "apart"; rowId: RowId }
  | { k: "pairKept"; rowId: RowId }
  | { k: "pairedOver"; rowId: RowId }
  /** Where an untouched row landed, kept when the bank's map moved since (`landed`). */
  | { k: "landed"; rowId: RowId }
  | { k: "loose"; rowId: RowId }
  | { k: "category"; id: CategoryId }
  | { k: "bankMap"; name: string }
  | { k: "person"; id: PersonId }
  /** A name someone goes by as a sender, by its `nameKey`: the person it is (`SenderName`). */
  | { k: "senderName"; key: string }
  | { k: "startingBalance"; id: string }
  | { k: "cashPayment"; id: string }
  /** One of your payee rules, by id (`PayeeRule`). */
  | { k: "rule"; id: string }
  | { k: "settlement"; kind: Settlement["kind"]; paymentRowId?: RowId; cashPaymentId?: string; share: ShareRef };

/** A settlement's value in its slot: how much, and when it was made. */
export interface SettlementValue {
  amount: Cents;
  at: Instant;
}

export interface Patch {
  slot: Slot;
  /** `undefined` means "not set". */
  before: unknown;
  after: unknown;
}

// ---------------------------------------------------------------- settlements

const refKey = (ref: ShareRef) => ("rowId" in ref ? `row:${ref.rowId}:${ref.person}` : `balance:${ref.startingBalanceId}`);

/** A settlement's identity: at most one of each kind per share (and per payment, for links). */
export function settlementKey(s: { kind: Settlement["kind"]; paymentRowId?: RowId | undefined; cashPaymentId?: string | undefined; share: ShareRef }): string {
  const via = s.kind === "link" ? s.paymentRowId : s.kind === "cash" ? (s.cashPaymentId ?? "") : "";
  return `${s.kind}|${via}|${refKey(s.share)}`;
}

function settlementSlot(s: Settlement): Slot {
  if (s.kind === "link") return { k: "settlement", kind: s.kind, paymentRowId: s.paymentRowId, share: s.share };
  if (s.kind === "cash" && s.cashPaymentId) return { k: "settlement", kind: s.kind, cashPaymentId: s.cashPaymentId, share: s.share };
  return { k: "settlement", kind: s.kind, share: s.share };
}

/** Settlements in the order they were made (ties keep their order). */
export function sortSettlements(settlements: Settlement[], settledAt: Record<string, Instant>): Settlement[] {
  return settlements
    .map((s, i) => ({ s, i, at: settledAt[settlementKey(s)] ?? "" }))
    .sort((a, b) => (a.at === b.at ? a.i - b.i : a.at < b.at ? -1 : 1))
    .map((x) => x.s);
}

// ---------------------------------------------------------------- reading and writing slots

function setKey<T>(record: Record<string, T>, key: string, value: T | undefined): Record<string, T> {
  const next = { ...record };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function upsertById<T extends { id: string }>(list: T[], id: string, value: T | undefined): T[] {
  if (value === undefined) return list.filter((x) => x.id !== id);
  const index = list.findIndex((x) => x.id === id);
  if (index === -1) return [...list, value];
  return list.map((x, i) => (i === index ? value : x));
}

export function readSlot(state: TabState, slot: Slot): unknown {
  switch (slot.k) {
    case "addedRow":
      return addedRowOf(state.ledger.rows.find((r) => r.id === slot.rowId));
    case "labels":
      return state.ledger.labels[slot.rowId];
    case "reviewed":
      return state.reviewed[slot.rowId];
    case "note":
      return state.notes[slot.rowId];
    case "pair":
      return state.pairs[slot.rowId];
    case "apart":
      return state.apart[slot.rowId];
    case "pairKept":
      return state.pairKept[slot.rowId];
    case "pairedOver":
      return state.pairedOver[slot.rowId];
    case "landed":
      return slot.rowId in state.landed ? state.landed[slot.rowId] : undefined;
    case "loose":
      return state.loose[slot.rowId];
    case "category":
      return state.categories.find((c) => c.id === slot.id);
    case "bankMap":
      return slot.name in state.bankMap ? state.bankMap[slot.name] : undefined;
    case "person":
      return state.ledger.people.find((p) => p.id === slot.id);
    case "senderName":
      return (state.ledger.senderNames ?? []).find((n) => nameKey(n.name) === slot.key);
    case "startingBalance":
      return state.ledger.startingBalances.find((b) => b.id === slot.id);
    case "cashPayment":
      return state.cashPayments.find((c) => c.id === slot.id);
    case "rule":
      return (state.ledger.rules ?? []).find((r) => r.id === slot.id);
    case "settlement": {
      const key = settlementKey(slot);
      const s = state.ledger.settlements.find((x) => settlementKey(x) === key);
      return s ? ({ amount: s.amount, at: state.settledAt[key] ?? "" } satisfies SettlementValue) : undefined;
    }
  }
}

export function writeSlot(state: TabState, slot: Slot, value: unknown): TabState {
  const ledger = state.ledger;
  switch (slot.k) {
    case "addedRow": {
      const others = ledger.rows.filter((r) => r.id !== slot.rowId);
      const rows = value === undefined ? others : [...others, addedSourceRow(slot.rowId, value as AddedRow)];
      return { ...state, ledger: { ...ledger, rows } };
    }
    case "labels":
      return { ...state, ledger: { ...ledger, labels: setKey(ledger.labels, slot.rowId, value as Labels | undefined) } };
    case "reviewed":
      return { ...state, reviewed: setKey(state.reviewed, slot.rowId, value as true | undefined) };
    case "note":
      return { ...state, notes: setKey(state.notes, slot.rowId, value as string | undefined) };
    case "pair":
      return { ...state, pairs: setKey(state.pairs, slot.rowId, value as RowId | undefined) };
    case "apart":
      return { ...state, apart: setKey(state.apart, slot.rowId, value as RowId[] | undefined) };
    case "pairKept":
      return { ...state, pairKept: setKey(state.pairKept, slot.rowId, value as PairKept | undefined) };
    case "pairedOver":
      return { ...state, pairedOver: setKey(state.pairedOver, slot.rowId, value as PairedOver | undefined) };
    case "landed":
      return withLanded(state, setKey(state.landed, slot.rowId, value as CategoryId | null | undefined));
    case "loose":
      return { ...state, loose: setKey(state.loose, slot.rowId, value as Loose[] | undefined) };
    case "category":
      return { ...state, categories: upsertById(state.categories, slot.id, value as Category | undefined) };
    case "bankMap":
      return withBankMap(state, setKey(state.bankMap, slot.name, value as CategoryId | null | undefined));
    case "person":
      return { ...state, ledger: { ...ledger, people: upsertById(ledger.people, slot.id, value as TabPerson | undefined) } };
    case "senderName": {
      const others = (ledger.senderNames ?? []).filter((n) => nameKey(n.name) !== slot.key);
      return { ...state, ledger: { ...ledger, senderNames: value ? [...others, value as SenderName] : others } };
    }
    case "startingBalance":
      return {
        ...state,
        ledger: { ...ledger, startingBalances: upsertById(ledger.startingBalances, slot.id, value as StartingBalance | undefined) },
      };
    case "cashPayment":
      return { ...state, cashPayments: upsertById(state.cashPayments, slot.id, value as CashPayment | undefined) };
    case "rule":
      return { ...state, ledger: { ...ledger, rules: upsertById(ledger.rules ?? [], slot.id, value as PayeeRule | undefined) } };
    case "settlement": {
      const key = settlementKey(slot);
      const v = value as SettlementValue | undefined;
      const others = ledger.settlements.filter((x) => settlementKey(x) !== key);
      if (!v) return { ...state, ledger: { ...ledger, settlements: others }, settledAt: setKey(state.settledAt, key, undefined) };
      const s: Settlement =
        slot.kind === "link"
          ? { kind: "link", paymentRowId: slot.paymentRowId ?? "", share: slot.share, amount: v.amount }
          : slot.kind === "cash" && slot.cashPaymentId
            ? { kind: "cash", share: slot.share, amount: v.amount, cashPaymentId: slot.cashPaymentId }
            : { kind: slot.kind, share: slot.share, amount: v.amount };
      const settledAt = setKey(state.settledAt, key, v.at);
      return { ...state, ledger: { ...ledger, settlements: sortSettlements([...others, s], settledAt) }, settledAt };
    }
  }
}

/** You said `a` and `b` aren't the same money: Tab never pairs them on its own (kept on both rows). */
export function keepApart(state: TabState, a: RowId, b: RowId): TabState {
  const add = (apart: Record<RowId, RowId[]>, x: RowId, y: RowId) => ((apart[x] ?? []).includes(y) ? apart : { ...apart, [x]: [...(apart[x] ?? []), y] });
  return { ...state, apart: add(add(state.apart, a, b), b, a) };
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Every slot that holds something in `state`. */
function slotsOf(state: TabState): Slot[] {
  return [
    ...state.ledger.rows.flatMap((r): Slot[] => (r.added ? [{ k: "addedRow", rowId: r.id }] : [])),
    ...Object.keys(state.ledger.labels).map((rowId): Slot => ({ k: "labels", rowId })),
    ...Object.keys(state.reviewed).map((rowId): Slot => ({ k: "reviewed", rowId })),
    ...Object.keys(state.notes).map((rowId): Slot => ({ k: "note", rowId })),
    ...Object.keys(state.pairs).map((rowId): Slot => ({ k: "pair", rowId })),
    ...Object.keys(state.apart).map((rowId): Slot => ({ k: "apart", rowId })),
    ...Object.keys(state.pairKept).map((rowId): Slot => ({ k: "pairKept", rowId })),
    ...Object.keys(state.pairedOver).map((rowId): Slot => ({ k: "pairedOver", rowId })),
    ...Object.keys(state.landed).map((rowId): Slot => ({ k: "landed", rowId })),
    ...Object.keys(state.loose).map((rowId): Slot => ({ k: "loose", rowId })),
    ...state.categories.map((c): Slot => ({ k: "category", id: c.id })),
    ...Object.keys(state.bankMap).map((name): Slot => ({ k: "bankMap", name })),
    ...state.ledger.people.map((p): Slot => ({ k: "person", id: p.id })),
    ...(state.ledger.senderNames ?? []).map((n): Slot => ({ k: "senderName", key: nameKey(n.name) })),
    ...state.ledger.startingBalances.map((b): Slot => ({ k: "startingBalance", id: b.id })),
    ...state.cashPayments.map((c): Slot => ({ k: "cashPayment", id: c.id })),
    ...(state.ledger.rules ?? []).map((r): Slot => ({ k: "rule", id: r.id })),
    ...state.ledger.settlements.map(settlementSlot),
  ];
}

const slotId = (slot: Slot) => (slot.k === "settlement" ? `settlement:${settlementKey(slot)}` : JSON.stringify(slot));

/**
 * The patches that turn `before` into `after`: every slot whose value differs,
 * with both values exactly. The bank's rows are never in a patch; a row you
 * added is (`addedRow`).
 */
export function diff(before: TabState, after: TabState): Patch[] {
  const seen = new Set<string>();
  const patches: Patch[] = [];
  for (const slot of [...slotsOf(before), ...slotsOf(after)]) {
    const id = slotId(slot);
    if (seen.has(id)) continue;
    seen.add(id);
    const a = readSlot(before, slot);
    const b = readSlot(after, slot);
    if (!deepEqual(a, b)) patches.push({ slot, before: a, after: b });
  }
  return patches;
}

/** Row ids a slot is about (for a row's history). */
export function rowsOfSlot(slot: Slot): RowId[] {
  switch (slot.k) {
    case "addedRow":
    case "labels":
    case "reviewed":
    case "note":
    case "pair":
    case "apart":
    case "pairKept":
    case "pairedOver":
    case "landed":
    case "loose":
      return [slot.rowId];
    case "settlement":
      return [...(slot.paymentRowId ? [slot.paymentRowId] : []), ...("rowId" in slot.share ? [slot.share.rowId] : [])];
    default:
      return [];
  }
}
