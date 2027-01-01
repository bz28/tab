/**
 * Tab's domain types: the app's source of truth for money. The database maps
 * to these later. Every amount is integer cents, money out is negative.
 */

/** An amount of money in integer cents. Money out is negative. */
export type Cents = number;

/** A calendar day, `YYYY-MM-DD`, in the user's time zone. */
export type LocalDate = string;

/** A moment in time, ISO 8601 with `Z` or an offset (`2026-12-31T23:30:00-05:00`). */
export type Instant = string;

export type RowId = string;
export type PersonId = string;
export type CategoryId = string;
export type AccountId = string;

/** You. Your own share of a row is the share whose person is `ME`. */
export const ME: PersonId = "me";

export type RowType = "Spending" | "Income" | "Transfer" | "Payback" | "Refund";

export interface Person {
  id: PersonId;
  name: string;
}

export interface Category {
  id: CategoryId;
  name: string;
  archived?: boolean;
}

export interface Account {
  id: AccountId;
  name: string;
  /** Last four digits only, as the bank shows it (none for Venmo). Never the full number. */
  mask: string | null;
  kind: "checking" | "credit" | "venmo";
}

/**
 * One transaction, exactly as the bank or Venmo sent it. Never edited:
 * everything you decide about it lives in its `Labels`.
 */
export interface Row {
  id: RowId;
  /** The account it's on. None on a row you added yourself (`added`): it's on no account. */
  accountId: AccountId | null;
  /** Integer cents; money out is negative. */
  amount: Cents;
  currency: "USD";
  name: string;
  /** The day the bank posted it. */
  postedDate: LocalDate;
  /** When you made the purchase, if the bank says; this is what dates a row. */
  authorizedAt?: Instant;
  /** The purchase day, if the bank gives a day but no time. */
  authorizedDate?: LocalDate;
  pending: boolean;
  /** The bank dropped this row or replaced it (a pending charge that posted). It counts nowhere. */
  removed?: boolean;
  /** The bank's category, already mapped to one of yours. */
  bankCategoryId: CategoryId | null;
  /** The bank's main category words (Plaid's primary, e.g. FOOD_AND_DRINK, INCOME, TRANSFER_IN), when it gave them. */
  bankCategory?: string | null;
  /**
   * The bank's own words for what the row is, as finely as it says
   * (Plaid's detailed personal finance category, e.g.
   * LOAN_PAYMENTS_CREDIT_CARD_PAYMENT). An untouched row's type
   * (`asIsType`) and the card-payment pairing rule read it.
   */
  bankDetail?: string;
  /**
   * The other account the provider names on the row, in its words, when it
   * names one: a Venmo "paid from Chase Checking ··0193", "transfer to
   * Chase ··0193", or "Venmo balance". Transfer pairing reads it.
   */
  namedAccount?: string;
  /** The kind of account it's on (worked out on read): money into Venmo could always be a friend (`mayBeAPerson`). */
  accountKind?: Account["kind"];
  /**
   * Bought before your start date (7 days before you first connected).
   * Worked out from the start date on every read, never stored. Untouched,
   * money in such a row that could be a person stays quiet (`asIsType`).
   */
  beforeTab?: boolean;
  /**
   * Who the money went to or came from, as the row names them (a Venmo row's person, the "Alex Chen" in
   * "Zelle from Alex Chen"), read when Tab loads the row. The money-in sender match reads it.
   */
  party?: string;
  /** How a bank row that names a person says the money moved ("Zelle from Alex Chen": Zelle), read with `party`. */
  via?: "Zelle";
  /**
   * A row you added yourself, for money your bank won't show (cash, or another way: `how`, in your words).
   * It's there to split and link: it adds nothing to your spend or total paid (`countsInSpend`).
   */
  added?: { how: string };
}

/** The part of a row that's one person's. Same sign as the row. */
export interface Share {
  person: PersonId;
  amount: Cents;
  /**
   * The payment whose "What did Sean pay you back for?" made this share (`paidBackFor`): the person wasn't on the
   * row until that payback said so. Recorded, never guessed, so unlinking that payment can ask "They weren't in
   * this?" and take the share off again (`takeBack`). It stays with the person's share while they're on the row,
   * whatever else changes on it (`withShares`); a plain unlink clears it (the share is then simply theirs).
   */
  madeBy?: RowId;
}

/**
 * How a row's shares were made. Even shares re-split when the row's amount or
 * people change; custom shares keep their proportions. "Just me" is an even
 * split with only you, and "not mine" an even split without you.
 */
export type SplitMode = "even" | "custom";

/** What you decided about a row. Rows you never touched have none (see `effectiveLabels`). */
export interface Labels {
  type: RowType;
  categoryId: CategoryId | null;
  mode: SplitMode;
  /** Always adds up exactly to the row's amount. */
  shares: Share[];
  /** For a Refund: the Spending row it refunds. Its shares shrink that row's shares. */
  refundOf?: RowId;
  /** For a Payback: the part not linked to any share ("$X left") counts as Income. */
  restIsIncome?: boolean;
  /** Set when Tab changed the shares on its own (a tip on a custom split) and you should confirm. */
  toConfirm?: boolean;
}

/** One share of a row, or a starting balance: something a person can owe you. */
export type ShareRef = { rowId: RowId; person: PersonId } | { startingBalanceId: string };

/** A debt from before Tab: "Alex owes $40". Links and cash can settle it like a share. */
export interface StartingBalance {
  id: string;
  person: PersonId;
  /** What they owe you, positive cents. */
  amount: Cents;
  date: LocalDate;
}

/**
 * How (part of) a share was settled. Amounts are positive cents.
 * - link: money in (`paymentRowId`) linked to the share, whoever sent it.
 * - cash: paid in cash; nothing to link.
 * - onMe: you decided they don't owe it; it becomes your spend.
 * At most one of each per share (and per payment, for links).
 */
export type Settlement =
  | { kind: "link"; paymentRowId: RowId; share: ShareRef; amount: Cents }
  | {
      kind: "cash";
      share: ShareRef;
      amount: Cents;
      /**
       * The payment another way (cash, a Zelle Tab doesn't see…) this piece belongs to, when you recorded one:
       * one payment can cover several shares, each its own piece. None on a share marked paid in cash on its own.
       */
      cashPaymentId?: string;
    }
  | { kind: "onMe"; share: ShareRef; amount: Cents };

/** Everything the math needs. Pure data; every function returns a new one. */
export interface Ledger {
  rows: Row[];
  /** Labels by row id. A row without labels is "as is": just you, the bank's category. */
  labels: Record<RowId, Labels>;
  people: Person[];
  startingBalances: StartingBalance[];
  settlements: Settlement[];
  /** Names people go by on bank and Venmo rows, remembered when you said who sent a payment ("Sam P" is Sam Park). */
  senderNames?: SenderName[];
  /** Your payee rules: the type or category every payment with one payee gets, where you haven't changed it yourself (`effectiveLabels`). */
  rules?: PayeeRule[];
}

/**
 * Who a payment is with, exactly as Tab reads the row (`payeeOf`): a merchant by its name, or a person a Zelle or
 * Venmo is with, by name, how and which way. Compared without case or extra spaces (`nameKey`), never by a guess.
 */
export interface Payee {
  /** The merchant as the row is called, or the person (`Row.party`). */
  name: string;
  /** How the money moved with a person. None for a merchant. */
  via: "Zelle" | "Venmo" | null;
  /** Money to them or from them, for a person (paying rent and being paid back are different things). None for a merchant: a rule covers both ways there. */
  direction: "to" | "from" | null;
}

/**
 * A payee rule: every payment with `payee` (on `accountId` only, when it names one) gets `type` and/or `categoryId`,
 * unless you changed that payment yourself. Never a split. Applied when rows are read (`effectiveLabels`); nothing is
 * written on the rows, so deleting the rule puts them back exactly.
 */
export interface PayeeRule {
  id: string;
  payee: Payee;
  accountId: AccountId | null;
  /** The type it sets (never a Refund, which needs its charge). Where the type doesn't fit a row's way (Income on money out), that row keeps its own. */
  type?: RowType;
  /** The category it sets; null is No category. */
  categoryId?: CategoryId | null;
}

/** A name someone goes by as a payment's sender, other than their own: one person per name (case and spaces aside). */
export interface SenderName {
  name: string;
  person: PersonId;
}

export type Result<T, E = LedgerError> = { ok: true; value: T } | { ok: false; error: E };

/** Why an operation can't be saved. Amounts are positive cents. */
export type LedgerError =
  | { code: "not-found"; what: string }
  | { code: "no-people" }
  | { code: "duplicate-person"; person: PersonId }
  | { code: "not-cents"; value: unknown }
  /** Custom shares don't add up to the row; `gap` is row minus shares (signed like the row). */
  /** `short`: the shares come to less than the row (some still to assign); otherwise they're over it. */
  | { code: "custom-gap"; gap: Cents; short: boolean }
  /** A custom share with the opposite sign to its row (a share is part of the row). */
  | { code: "wrong-sign"; person: PersonId }
  /** Linking more than the payment holds: "$X over". */
  | { code: "payment-over"; over: Cents }
  /** Settling more than a share has open. */
  | { code: "share-over"; share: ShareRef; over: Cents }
  | { code: "not-money-in"; rowId: RowId }
  | { code: "not-owed"; share: ShareRef }
  | { code: "refund-too-big"; over: Cents }
  | { code: "same-person-twice"; person: PersonId }
  | { code: "last-person" }
  /** carryOver: the posted row already has decisions of its own; you choose, Tab doesn't merge them. */
  | { code: "posted-already-labeled"; rowId: RowId }
  /** carryOver: the posted row went the other way (money in vs out); it isn't the same purchase. */
  | { code: "sign-changed"; rowId: RowId }
  /** A refund of a charge is split the way that charge is; change the charge (`rowId`) instead. */
  | { code: "refund-follows-charge"; rowId: RowId }
  /** "On me" needs a purchase to count in; a starting balance has none. */
  | { code: "starting-balance-not-on-me" }
  /** A payment another way covers more than the shares it can go to have open. */
  | { code: "paid-over"; over: Cents; picked: boolean }
  /** "I covered it" for more than their purchases' shares have open (what they owed before Tab can't be on you). */
  | { code: "on-me-over"; over: Cents; picked: boolean }
  /** A payback for more than they owe on a purchase with a refund (`over`): a bigger share there is set on its own screen. */
  | { code: "purchase-refunded"; rowId: RowId; over: Cents }
  /** Only a purchase (money out, Spending) can be what a payback paid for. */
  | { code: "not-a-purchase"; rowId: RowId }
  /** A new share bigger than your own part of the purchase: you can only hand over what's yours. */
  | { code: "more-than-yours"; rowId: RowId; over: Cents }
  /** Only a share a payment's payback made (`Share.madeBy`) can be taken off with it. */
  | { code: "not-made-by"; rowId: RowId };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = (error: LedgerError): Result<never> => ({ ok: false, error });
