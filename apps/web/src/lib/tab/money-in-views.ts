/**
 * The money-in card's views as one explicit state: which one shows, and where
 * Back goes. Pure. Each view keeps its own answer (the card holds each in the
 * view's own state, and every view stays mounted), so moving between views
 * never touches an answer; Enter and the main button take the answer of the
 * view on screen, and only that one.
 *
 *   shares   "Is Alex paying you back?": his open shares, ticked (only when the sender owes you)
 *   paidFor  "What did Alex pay you back for?": any purchases, with amounts
 *   refund   "Refund of which charge?": a charge is the answer, tapped (nothing for Enter to send)
 */
import type { Change } from "@/lib/labels/changes";

export type MoneyInView = "shares" | "paidFor" | "refund";

export interface MoneyInViews {
  shown: MoneyInView;
  /** Where Back goes: the view this one was opened from (none: the card's first view). */
  from: MoneyInView | null;
}

/** What a view would answer now: a change to draft, or what's missing, in words. */
export type ViewAnswer = { change: Change } | { problem: string };

/** The view a card starts on: its draft's own, else his open shares when the sender owes you, else what it paid back for. */
export function firstView(owes: boolean, drafted: Change["kind"] | undefined): MoneyInViews {
  const shown: MoneyInView = drafted === "refund" ? "refund" : drafted === "paidBackFor" || !owes ? "paidFor" : "shares";
  return { shown, from: null };
}

/** The card's home view, where Back goes when there's nowhere else: his open shares when he owes you, else what it paid back for. */
export const homeView = (owes: boolean): MoneyInView => (owes ? "shares" : "paidFor");

/** Open another view: Back from it returns here. Opening the one on screen changes nothing; the shares view exists only when the sender owes you. */
export function go(views: MoneyInViews, to: MoneyInView, owes: boolean): MoneyInViews {
  if (to === views.shown || (to === "shares" && !owes)) return views;
  return { shown: to, from: views.shown };
}

/** Back: to the view this one was opened from, or the card's home view. */
export function back(views: MoneyInViews, owes: boolean): MoneyInViews {
  const to = views.from ?? homeView(owes);
  return to === views.shown ? views : { shown: to, from: null };
}

/** The view on screen: the shown one, except his open shares once he owes nothing (another card's draft can settle them), which falls to what it paid back for. */
export const onScreen = (views: MoneyInViews, owes: boolean): MoneyInView => (views.shown === "shares" && !owes ? "paidFor" : views.shown);

/** What Enter (and the main button) answers: the view on screen's own answer, never another view's. */
export const mainAnswer = (views: MoneyInViews, owes: boolean, answers: Record<MoneyInView, ViewAnswer>): ViewAnswer => answers[onScreen(views, owes)];

/**
 * Who a money-in card can name in its answer: only people the server knows. Another card's draft can plan someone
 * new, with an id only this screen has; an answer naming that id couldn't be confirmed, so they're matched by name
 * instead (Confirm makes them first, then finds them by that name).
 */
export function namable<P extends { id: string }>(planned: readonly P[], saved: readonly { id: string }[]): P[] {
  const known = new Set(saved.map((p) => p.id));
  return planned.filter((p) => known.has(p.id));
}

/** A payback suggestion only for a sender the server knows: shares of someone only planned aren't offered. */
export function knownSender<S extends { person: string | null }>(suggestion: S | null, saved: readonly { id: string }[]): S | null {
  return suggestion && suggestion.person !== null && !saved.some((p) => p.id === suggestion.person) ? null : suggestion;
}
