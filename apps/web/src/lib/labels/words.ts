/**
 * Plain words for what the write path refuses, and for what a change did.
 * Every refusal reads as a sentence a person can act on ("$10.00 over").
 */
import type { Cents, LedgerError, Problem } from "@tab/ledger";

import { formatCents } from "@/lib/money";

import { refWords } from "./plan-parts";
import type { TabState } from "./state";

export const money = (cents: number) => formatCents(cents);

/**
 * What counts before you review, in one true sentence, said the same on every screen that says it (To review's note,
 * a payment's screen, Home, the summary): a payment you haven't reviewed is yours in the bank's category; your
 * answers move the numbers only once you save them.
 */
export const UNREVIEWED_COUNTS = "Until you review it, a payment counts as yours in the bank's category.";
export const SAVE_CHANGES_NUMBERS = "Your answers change the numbers when you save.";
export const WHAT_COUNTS = `${UNREVIEWED_COUNTS} ${SAVE_CHANGES_NUMBERS}`;
export const signedMoney = (cents: number) => formatCents(cents, "USD", { signed: true });

/** The bank's category words as a person would write them: "FOOD_AND_DRINK" → "Food and drink". */
export function bankWords(words: string): string {
  const plain = words.replace(/_/g, " ").toLowerCase().trim();
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** Why a money-math step can't be saved, in words. */
export function ledgerErrorWords(error: LedgerError): string {
  switch (error.code) {
    case "not-found":
      return "That isn't here";
    case "no-people":
      return "Pick at least one person";
    case "duplicate-person":
    case "same-person-twice":
      return "Someone is in the split twice";
    case "not-cents":
      return "Amounts are whole cents, more than $0";
    case "custom-gap": {
      return gapWords(error.gap, error.short);
    }
    case "wrong-sign":
      return "A share is part of its row, so it can't go the other way";
    case "payment-over":
      return `${money(error.over)} over: a payment can't cover more than itself`;
    case "share-over":
      return `${money(error.over)} more than that share has open`;
    case "not-money-in":
      return "Only money that came in can do that";
    case "not-owed":
      return "Nobody owes you that share";
    case "refund-too-big":
      return `The refund is ${money(error.over)} more than is left to refund`;
    case "last-person":
      return "Someone has to stay on the split";
    case "posted-already-labeled":
      return "That row has labels of its own already";
    case "sign-changed":
      return "That row went the other way, so it isn't the same purchase";
    case "refund-follows-charge":
      return "A refund is split the way its charge is: change the charge's split instead";
    case "starting-balance-not-on-me":
      return "A starting balance can't be on you: change or remove it instead";
    case "paid-over":
      return error.picked
        ? `That's ${money(error.over)} more than the shares you ticked have open: tick more, or lower the amount`
        : `That's ${money(error.over)} more than they owe: add what they owed before Tab first`;
    case "on-me-over":
      return error.picked
        ? `That's ${money(error.over)} more than the shares you ticked have open: tick more, or lower the amount`
        : `That's ${money(error.over)} more than their shares have open`;
    case "purchase-refunded":
      return `That's ${money(error.over)} more than they owe on that purchase: it has a refund, so a bigger share is set on its own screen`;
    case "not-a-purchase":
      return "Pick a purchase: money out that's spending";
    case "more-than-yours":
      return `That's ${money(error.over)} more than your part of that purchase`;
    case "not-made-by":
      return "That share wasn't added by this payment, so it stays: just unlink it";
  }
}

/**
 * A broken rule `check` found, in words. Seeing one means the change would break the math, so it's refused.
 * `state` is the one before the change: where what the change would take away is still there to name.
 */
export function problemWords(problem: Problem, state: TabState): string {
  switch (problem.code) {
    case "shares-dont-add-up":
      return `The shares don't add up to the row: ${money(Math.abs(problem.gap))} gap`;
    case "not-cents":
      return "Amounts are whole cents";
    case "payment-over":
      return `${money(problem.over)} over: a payment can't cover more than itself`;
    case "share-over":
      return `That share would be settled ${money(problem.over)} past what it owes: unlink or lower it first`;
    case "unknown-person":
      return "That person isn't in Tab";
    case "wrong-sign":
      return "A share is part of its row, so it can't go the other way";
    case "link-from-gone-payment":
      return "That payment is gone (the bank dropped it), so it can't pay anything back now";
    case "refund-of-gone-charge":
      return "A refund would point at a charge that isn't spending any more";
    case "refund-over":
      return `Refunds would be ${money(problem.over)} more than the charge`;
    case "link-from-non-payback":
      return "Only a payback's money can pay shares back: unlink it first";
    case "added-row-type":
      return "A payment you added is Spending, Income or a Payback: never a transfer or a refund";
    case "refund-of-added-row":
      return "A payment you added can't be refunded: change or delete it instead";
    case "settlement-on-dropped-row":
      return "The bank dropped that purchase, so nothing can be paid back on it now";
    case "settlement-on-gone-share": {
      const { settlement: s } = problem;
      const share = refWords(state, s.share, s.amount);
      if (s.kind === "link") return `${share} is paid back: unlink it first`;
      return s.kind === "cash" ? `${share} is marked paid in cash: take that off first` : `${share} is on you: take that off first`;
    }
  }
}

/** Custom shares that don't add up, in the screen's words (never "row"): what's left to place, or how far over they go. */
export function gapWords(gap: Cents, short: boolean): string {
  return short ? `${money(Math.abs(gap))} left to place` : `${money(Math.abs(gap))} over: the shares add up to more than it cost`;
}

// ---------------------------------------------------------------- the word list's phrases, one place each

/**
 * A debt from before your start date (a starting balance), named one way on every screen: Home's Owed to you, a
 * person's page, the lists of what money in can pay, history. The word list's "Before Tab". Lowercase, like every
 * other name of what a share is part of ("your $30.00 Venmo to Jordan Lee"), so it reads inside a sentence ("for
 * what they owed before Tab"); `sentence` starts one with it, and `owedBeforeTab("Sam Park")` names whose.
 */
export const owedBeforeTab = (who = "they") => `what ${who} owed before Tab`;
export const OWED_BEFORE_TAB = owedBeforeTab();

/**
 * The same debt as a label on its own (a list line, Home's "for" under a name, a To review tick): named, with a
 * capital, "What Alex owed before Tab", so a page about Alex never says "they" and every screen names it alike.
 */
export const owedBeforeTabLabel = (name: string) => sentence(owedBeforeTab(name.split(" ")[0] || name));

/** A phrase as the start of a line: its first letter a capital ("What they owed before Tab"). */
export const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What a link from someone's page says it did: "Linked $83.40 from Sam" (what it linked, and whose money it was). */
export const linkedWords = (cents: Cents, first: string) => `Linked ${money(cents)} from ${first}`;

/**
 * The hidden side of a pair, said one way: which payment it's the same money as, and where that money counts.
 * "Same money as Venmo −$56.30 · counted there" when the other side counts (a purchase, a payback); when both are
 * transfers, neither counts: "· both between your accounts"; and while the other side is a pending charge the bank
 * dropped (a pair kept until its posted row comes), it counts nowhere: "· waiting for it to post". `short` is the
 * list's badge ("counted in Venmo", "same money" for two transfers, "waiting to post").
 */
export function sameMoneyWords(other: { where: string; amount: Cents; counts: boolean; waiting?: boolean }): { long: string; short: string } {
  // The other side is a pending charge the bank dropped, kept paired until its posted row comes: it counts nowhere yet.
  if (other.waiting) return { long: `Same money as ${other.where} ${signedMoney(other.amount)} · waiting for it to post`, short: "waiting to post" };
  return {
    long: `Same money as ${other.where} ${signedMoney(other.amount)} · ${other.counts ? "counted there" : "both between your accounts"}`,
    short: other.counts ? `counted in ${other.where}` : "same money",
  };
}

// ---------------------------------------------------------------- paid back another way

/**
 * The How choice for money paid back off your accounts: Cash, Zelle, or Other (your own words: Apple Cash, a check).
 * A payment another way keeps how as words (`CashPayment.how`): "Cash", "Zelle", or what you typed, so the choice is
 * read back from the words and nothing else is stored.
 */
export const PAID_WAYS = ["Cash", "Zelle", "Other"] as const;
export type PaidWay = (typeof PAID_WAYS)[number];

/** Stored words read as the How choice: "Cash" and "Zelle" (case and spaces aside) are theirs; anything else is Other, in those words. */
export function paidWay(how: string): { way: PaidWay; words: string } {
  const typed = how.trim();
  const named = PAID_WAYS.find((w) => w !== "Other" && w.toLowerCase() === typed.toLowerCase());
  return named ? { way: named, words: "" } : { way: "Other", words: typed };
}

/** The words a How choice is stored as: the choice's own name, or for Other what you typed (typing "cash" is Cash). */
export function paidHow(way: PaidWay, words: string): string {
  return way === "Other" ? (paidWay(words).way === "Other" ? words.trim() : paidWay(words).way) : way;
}

/** How a payment another way reads, everywhere: "Paid in cash", "Paid by Zelle", "Paid by Apple Cash". */
export const paidHowWords = (how: string) => (paidWay(how).way === "Cash" ? "Paid in cash" : `Paid by ${how.trim()}`);
