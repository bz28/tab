"use client";

import Link from "next/link";

import { Money } from "@/components/money";
import { formatDay } from "@/lib/dates";
import type { MoneyIn } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { useThisYear } from "@/lib/tab/today";
import { linkHref } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";

/**
 * The top of a person's page: their money in that isn't linked yet (`waitingFrom`), so "did they pay me?" is
 * answered before anything else. One line each, newest first: "$83.40 from Sam, Dec 28 · Venmo", with Link, which
 * goes where Link goes for that payment anywhere (`linkHref`: its To review card while it asks there, else the Link
 * sheet). Nothing waiting: nothing shown (amber only when something waits for you).
 */
export function PersonWaiting({ waiting, first, back }: { waiting: MoneyIn[]; first: string; back: string }) {
  const tab = useTabView();
  const thisYear = useThisYear();
  if (waiting.length === 0) return null;
  return (
    <section aria-labelledby="waiting-to-link" data-testid="person-waiting" className="flex flex-col gap-1 rounded-xl border border-attention/25 bg-attention-soft py-2 pr-2 pl-4">
      <h2 id="waiting-to-link" className="text-caption font-semibold text-attention">
        Waiting to link
      </h2>
      <ul className="flex max-h-[15rem] flex-col divide-y divide-attention/15 overflow-y-auto overscroll-contain">
        {waiting.map((m) => (
          <li key={m.id} data-testid="waiting-payment" className="flex min-h-12 items-center gap-3 py-1">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">
                {m.left < m.amount ? (
                  <>
                    <Money cents={m.left} /> left of {formatCents(m.amount)}
                  </>
                ) : (
                  <Money cents={m.left} />
                )}{" "}
                from {first}, {formatDay(m.date, thisYear)}
              </span>
              <span className="truncate text-caption text-muted-foreground">{m.account}</span>
            </span>
            <Link
              href={linkHref(tab, m.id, back)}
              aria-label={`Link the ${formatCents(m.left)} from ${first}, ${formatDay(m.date, thisYear)}`}
              // A quiet pill: one per payment, so none of them is the page's one main (ink) button.
              className="tap press inline-flex h-9 shrink-0 items-center rounded-full border bg-card px-4 text-caption font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              Link
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
