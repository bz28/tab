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
