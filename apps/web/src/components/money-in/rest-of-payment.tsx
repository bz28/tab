"use client";

import { Term } from "@/components/info-tip";
import { Segments } from "@/components/sheets/parts";
import { formatCents } from "@/lib/money";

/** What the rest of a payment is, in words: left to link later ("$0.55 left on the payment"), or counted as income. */
export const restWords = (cents: number, income: boolean): string =>
  income ? `${formatCents(cents)} left counts as income` : `${formatCents(cents)} left on the payment`;

/**
 * The one place that says what happens to the rest of a payment, in the sticky footer next to Save, wherever
 * "What did Sam pay you back for?" is asked (the Link sheet, the money-in card). When something is left once
 * Save is done (after what you ticked), it says how much and asks: Leave it
 * (the default: it stays on the payment as "$X left", to link later) or Count it as income. So Save always
 * works in one tap. Otherwise it says what Save would do, or what's missing (loud once Save was pressed).
 */
export function RestOfPayment({
  status,
  tried,
  owes = null,
  rest,
  restIsIncome,
  onRestIsIncome,
}: {
  /** What Save would do ("Sam paid you back $20.00 for Airbnb"), or what's still missing. */
  status: { words: string } | { problem: string };
  /** Save was pressed: a problem is said as one. */
  tried: boolean;
  /** What the sender owes you today and after Save (`personCard`'s owesYou, less what the picks pay of it); none for someone new. */
  owes?: { first: string; now: number; after: number } | null;
  /** What's left on the payment once Save is done, in cents: nothing (0 or less) asks nothing. */
  rest: number;
  restIsIncome: boolean;
  onRestIsIncome: (income: boolean) => void;
}) {
  const problem = "problem" in status ? status.problem : null;
  // What's missing first (quiet, then an alert once Save was pressed); then, with something left, the choice for it,
  // which is the footer's line; else what Save does.
  const choose = problem === null && rest > 0;
  const line =
    problem !== null ? (
      <span data-testid="link-problem" role={tried ? "alert" : undefined} className={tried ? "font-medium text-attention" : "text-muted-foreground"}>
        {problem}
      </span>
    ) : choose ? null : (
      <span data-testid="link-left">{"words" in status ? status.words : ""}</span>
    );
  return (
    <div data-testid="rest-of-payment" className="flex min-w-0 flex-col gap-2 text-caption">
      {owes && (
        <p data-testid="owes-after" className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span>{owes.after === owes.now ? `${owes.first} owes you` : `After Save, ${owes.first} owes you`}</span>
          <span className="tabular-nums">
            {owes.after !== owes.now && (
              <>
                <s className="text-muted-foreground">{formatCents(owes.now)}</s>{" "}
              </>
            )}
            <span className={owes.after !== owes.now ? "font-semibold text-positive" : "font-semibold"}>{formatCents(owes.after)}</span>
          </span>
        </p>
      )}
      {choose && (
        <>
          <p data-testid="rest-left" className="font-medium">
            <Term name="xLeft" label={`${formatCents(rest)} left`} /> on the payment
          </p>
          <Segments
            label={`The ${formatCents(rest)} left`}
            value={restIsIncome ? "income" : "left"}
            onChange={(v) => onRestIsIncome(v === "income")}
            options={[
              { value: "left", label: "Leave it" },
              { value: "income", label: "Count it as income" },
            ]}
          />
        </>
      )}
      {line}
    </div>
  );
}
