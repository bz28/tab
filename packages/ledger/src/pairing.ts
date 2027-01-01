/**
 * Transfer pairing (rule 5): the same money in two places counts once.
 *
 * Exact rules, never a guess. Two rows can be the same money when:
 * - venmo: a Venmo row and a bank or card row whose name says Venmo
 *   (VENMO PAYMENT, VENMO CASHOUT), the same amount, the right way round
 *   (a payment from your bank: both money out; a transfer to or from your
 *   bank: opposite ways, and the Venmo row says it's a transfer, cash out
 *   or money added), within 3 days, in the account the Venmo row names
 *   when it names one. A Venmo paid from your Venmo balance, or naming an
 *   account you haven't connected, expects no bank row.
 * - card: a card payment on a credit card (money in, its name says payment)
 *   and money out of checking for the same amount within 3 days that pays a
 *   card: its name says card, credit or autopay, or the bank files it as a
 *   credit card payment. A payment to a person (Zelle, Venmo, Cash App,
 *   PayPal) never is. When it names the card's last four ("ending in 8811")
 *   they must be this card's, and it never names another of your cards.
 * - own: money out of one of your bank or card accounts and money in to
 *   another of your bank accounts (not a card: a card's payment is the card
 *   rule's), the same amount, within 3 days, both filed by the bank as a
 *   transfer of your own money (an account transfer, savings or investments:
 *   TRANSFER_OUT_ACCOUNT_TRANSFER out, TRANSFER_IN_ACCOUNT_TRANSFER in; never
 *   an ATM withdrawal or a check deposited), and
 *   neither naming a person's payment app (Zelle, Venmo, Cash App, PayPal):
 *   Chase to Citi, checking to savings. A Zelle to a friend looks the same to
 *   the bank, so its name is what keeps it out.
 *
 * A pair is made only when each row has exactly one possible match. A row
 * with two or more is a tie: you pick. A pending row is a candidate like any
 * other (it pairs only when the match is exact, and its pair moves to the row
 * it posts as). Rows already paired, dropped by the bank, kept apart by you,
 * or that you decided about (a type other than its own or Transfer, a split,
 * a refund, a link from it, "the rest is income"; on a side pairing would make
 * a transfer) are left alone. A category alone doesn't stop a pair.
 */
import { daysBetween } from "./dates";
import { asIsType } from "./ledger";
import { ME, type Account, type AccountId, type Labels, type Row, type RowId, type Settlement } from "./types";

/** How far apart (in days, by the day each row posted) the two rows of a pair may be. */
export const PAIR_WINDOW_DAYS = 3;

export interface PairingInput {
  rows: Row[];
  accounts: Account[];
  labels: Record<RowId, Labels>;
  /** Links, cash and on-me marks: a payment you linked is one you decided about. */
  settlements: Settlement[];
  /** Pairs already made: hidden row → the row that counts. */
  pairs: Record<RowId, RowId>;
  /** Rows you said are not the same money (you unpaired them, or picked "neither"): row → rows to keep it apart from. */
  apart: Record<RowId, RowId[]>;
}

export type PairRule = "venmo" | "card" | "own";

/** Two rows that are the same money: `hidden` becomes a Transfer and leaves the totals; `counted` stays (a Transfer too when the money moved between your accounts). */
export interface Match {
  hidden: RowId;
  counted: RowId;
  rule: PairRule;
}

export interface Pairing {
  /** Rows with exactly one match each, in row order: pair them. */
  pairs: Match[];
  /** Rows with two or more matches: row → its possible matches, in row order. You pick. */
  ties: Record<RowId, RowId[]>;
}

/** What a row's named account resolves to. */
export type Named = { kind: "none" } | { kind: "balance" } | { kind: "account"; id: AccountId } | { kind: "unknown" };

/** Which of your accounts the provider's words name: by its last four, else by its whole name; "unknown" when neither picks exactly one. */
export function namedAccount(words: string | undefined, accounts: Account[]): Named {
  const said = words?.trim().toLowerCase() ?? "";
  if (!said) return { kind: "none" };
  if (/\bbalance\b/.test(said)) return { kind: "balance" };
  const banks = accounts.filter((a) => a.kind !== "venmo");
  const fours: string[] = said.match(/\d{4}/g) ?? [];
  const byMask = banks.filter((a) => a.mask && fours.includes(a.mask));
  if (byMask.length === 1 && byMask[0]) return { kind: "account", id: byMask[0].id };
  if (byMask.length === 0) {
    const byName = banks.filter((a) => said.includes(a.name.toLowerCase()));
    if (byName.length === 1 && byName[0]) return { kind: "account", id: byName[0].id };
  }
  return { kind: "unknown" };
}

const namesVenmo = (r: Row) => /venmo/i.test(r.name);
/** A payment to or from a person through a payment app: never a card payment. */
const toAPerson = (r: Row) => /zelle|venmo|cash ?app|paypal|apple cash/i.test(r.name);
/** Money out of checking that pays a credit card, by its words or the bank's category. */
const paysACard = (r: Row) => r.bankDetail === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" || /\b(card|credit|crd|autopay)\b/i.test(r.name);
/** The last four a row names for the card it pays ("card ending in 8811", "ACCT XXXX8811"), if it names them. */
const namedFour = (r: Row): string | null => /(?:ending(?:\s+in)?|card|acct|account|x{2,}|\*+|\.{2,}|··)\s*#?\s*(\d{4})\b/i.exec(r.name)?.[1] ?? null;
/**
 * What the bank files as your money moving between accounts, on the way out or in: an account transfer, savings, or
 * investments (TRANSFER_OUT_ACCOUNT_TRANSFER…). Not the rest of the group: cash out of an ATM
 * (TRANSFER_OUT_WITHDRAWAL), a check you deposit (TRANSFER_IN_DEPOSIT), a cash advance, or the bank's "other".
 */
const OWN_MOVE_WORDS = ["ACCOUNT_TRANSFER", "SAVINGS", "INVESTMENT_AND_RETIREMENT_FUNDS"];
const filedAs = (r: Row, group: "TRANSFER_OUT" | "TRANSFER_IN") => OWN_MOVE_WORDS.some((w) => r.bankDetail === `${group}_${w}`);
/** A Venmo row that moves your own money: a transfer to or from your bank, a cash out, money added. */
const movesMoney = (r: Row) => /transfer|cash ?out|add(ed)? (money|funds)/i.test(r.name);

/**
 * The card rule's evidence, on its own: `card` is a card's payment (money in
 * on a credit card, its name says payment) and `out` is money out of checking,
 * for the same amount, that pays this card (by its words or the bank's credit
 * card payment category; never a payment to a person; its last four, if named,
 * this card's; never another of your cards). The window and "exactly one
 * match" are the caller's.
 */
export function paysThisCard(out: Row, card: Row, accounts: Account[]): boolean {
  return out.amount === -card.amount && cardPaymentShape(out, card, accounts);
}

/**
 * The card rule's evidence without the amount: the words, the accounts and the last four. A card pair the rule made
 * whose sides later come to differ in amount keeps this shape; whether it's still the same money is yours to say
 * (D14), so the sync's re-check of older card pairs (D9) reads only this.
 */
export function cardPaymentShape(out: Row, card: Row, accounts: Account[]): boolean {
  const kind = (r: Row) => accounts.find((a) => a.id === r.accountId)?.kind;
  if (kind(card) !== "credit" || card.amount <= 0 || !/payment|autopay/i.test(card.name) || toAPerson(card)) return false;
  if (kind(out) !== "checking" || out.amount >= 0 || toAPerson(out) || !paysACard(out)) return false;
  const mask = accounts.find((a) => a.id === card.accountId)?.mask ?? null;
  const four = namedFour(out);
  if (four !== null && mask !== null && four !== mask) return false; // it names another card's last four
  const cardMasks = accounts.filter((a) => a.kind === "credit" && a.mask).map((a) => a.mask ?? "");
  const fours: string[] = out.name.match(/\d{4}/g) ?? [];
  return !fours.some((f) => f !== mask && cardMasks.includes(f)); // it pays another of your cards
}

/** Every pair of rows that could be the same money right now, before counting how many each row has. */
export function possibleMatches(input: PairingInput): Match[] {
  // A row you added is on no account (null): never one side of the same money.
  const kind = new Map<string | null, Account["kind"]>(input.accounts.map((a) => [a.id, a.kind]));
  const paired = new Set([...Object.keys(input.pairs), ...Object.values(input.pairs)]);
  // A pending row is a candidate too: while it waits to post it's still the same money, and its pair moves to the posted row.
  const free = (r: Row) => !r.removed && r.amount !== 0 && !paired.has(r.id) && r.added === undefined;
  // A row you decided about: a type other than the one it has as is (or Transfer), a split, a refund, a link from it,
  // or "the rest is income". A category alone isn't one.
  const linked = new Set(input.settlements.flatMap((s) => (s.kind === "link" ? [s.paymentRowId] : [])));
  const decided = (r: Row) => {
    if (linked.has(r.id)) return true;
    const l = input.labels[r.id];
    if (!l || l.type === "Transfer") return false;
    return l.type !== asIsType(r) || l.shares.some((s) => s.person !== ME) || l.refundOf !== undefined || l.restIsIncome === true;
  };
  const keptApart = (a: RowId, b: RowId) => (input.apart[a] ?? []).includes(b) || (input.apart[b] ?? []).includes(a);
  const rows = input.rows.filter(free);
  // Rows by size and day, so each row looks only at rows of its size within the window (the rules run on every change, over every row).
  const first = rows[0]?.postedDate;
  const day = new Map(rows.map((r) => [r.id, first ? daysBetween(first, r.postedDate) : 0]));
  const key = (cents: number, d: number) => `${Math.abs(cents)}@${d}`;
  const bucket = new Map<string, Row[]>();
  for (const r of rows) {
    const k = key(r.amount, day.get(r.id) ?? 0);
    const group = bucket.get(k);
    if (group) group.push(r);
    else bucket.set(k, [r]);
  }
  const sameSize = (r: Row) => {
    const d = day.get(r.id) ?? 0;
    const near: Row[] = [];
    for (let offset = -PAIR_WINDOW_DAYS; offset <= PAIR_WINDOW_DAYS; offset++) {
      for (const o of bucket.get(key(r.amount, d + offset)) ?? []) if (o.id !== r.id) near.push(o);
    }
    return near;
  };

  const matches: Match[] = [];
  const add = (hidden: Row, counted: Row, rule: PairRule) => {
    // Pairing makes the hidden row a Transfer, and the counted one too when the money moved between accounts: never over a label you chose.
    if (decided(hidden)) return;
    if (hidden.amount * counted.amount < 0 && decided(counted)) return;
    if (keptApart(hidden.id, counted.id)) return;
    matches.push({ hidden: hidden.id, counted: counted.id, rule });
  };

  for (const r of rows) {
    if (kind.get(r.accountId) === "venmo") {
      const named = namedAccount(r.namedAccount, input.accounts);
      if (named.kind === "balance" || named.kind === "unknown") continue;
      for (const bank of sameSize(r)) {
        const bankKind = kind.get(bank.accountId);
        if (!bankKind || bankKind === "venmo" || !namesVenmo(bank)) continue;
        if (named.kind === "account" && bank.accountId !== named.id) continue;
        if (r.amount > 0 && bank.amount > 0) continue; // money in on both sides isn't one movement
        // Opposite ways is money between your accounts, so the Venmo row must say it's a transfer (a cash out, money added);
        // a payment to or from a friend never is, whatever the bank row says.
        if (r.amount * bank.amount < 0 && !movesMoney(r)) continue;
        add(bank, r, "venmo");
      }
    }
    if (kind.get(r.accountId) === "credit" && r.amount > 0) {
      for (const out of sameSize(r)) if (paysThisCard(out, r, input.accounts)) add(out, r, "card");
    }
    // Your own money between two of your accounts: hidden on the side it left (as `pairSides` hides one by hand).
    const outKind = kind.get(r.accountId);
    if (outKind && outKind !== "venmo" && r.amount < 0 && filedAs(r, "TRANSFER_OUT") && !toAPerson(r)) {
      for (const into of sameSize(r)) {
        if (into.accountId === r.accountId || kind.get(into.accountId) !== "checking") continue;
        if (into.amount !== -r.amount || !filedAs(into, "TRANSFER_IN") || toAPerson(into)) continue;
        add(r, into, "own");
      }
    }
  }
  return matches;
}

/** Runs the rules: pairs where each row has exactly one match, ties where a row has more. */
export function findTransfers(input: PairingInput): Pairing {
  const matches = possibleMatches(input);
  const others = new Map<RowId, Set<RowId>>();
  const link = (a: RowId, b: RowId) => others.set(a, new Set([...(others.get(a) ?? []), b]));
  for (const m of matches) {
    link(m.hidden, m.counted);
    link(m.counted, m.hidden);
  }
  const one = (id: RowId) => others.get(id)?.size === 1;
  const order = new Map(input.rows.map((r, i) => [r.id, i]));
  const byOrder = (a: RowId, b: RowId) => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  const pairs = matches.filter((m) => one(m.hidden) && one(m.counted)).sort((a, b) => byOrder(a.hidden, b.hidden));
  const ties: Record<RowId, RowId[]> = {};
  for (const id of [...others.keys()].sort(byOrder)) {
    const set = others.get(id);
    if (set && set.size > 1) ties[id] = [...set].sort(byOrder);
  }
  return { pairs, ties };
}

/**
 * Two rows you say are the same money, paired by hand from `start` (a row you
 * marked a Transfer): which one leaves your totals and the main list
 * (`hidden`) and which one counts. Both going the same way is the same payment
 * seen twice, and `start` is the copy, so it's hidden and `other` counts as
 * whatever it is (hiding `other` instead would leave the money counted
 * nowhere). Opposite ways is money between your accounts, a Transfer on both
 * sides, hidden the way the rules hide it: the bank's row beside a Venmo one,
 * else the side the money left.
 */
export function pairSides(start: Row, other: Row, accounts: readonly Account[]): { hidden: RowId; counted: RowId } {
  const hide = (hidden: Row, counted: Row) => ({ hidden: hidden.id, counted: counted.id });
  if (start.amount * other.amount > 0) return hide(start, other);
  const venmo = (r: Row) => accounts.find((x) => x.id === r.accountId)?.kind === "venmo";
  if (venmo(start) !== venmo(other)) return venmo(start) ? hide(other, start) : hide(start, other);
  return start.amount < 0 ? hide(start, other) : hide(other, start);
}
