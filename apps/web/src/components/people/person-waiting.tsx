"use client";

import Link from "next/link";

import { Money } from "@/components/money";
import { formatCount } from "@/lib/counts";
import { formatDay } from "@/lib/dates";
import { waitingSum, type MoneyIn } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { fromWords } from "@/lib/labels/waiting-words";
import { useThisYear } from "@/lib/tab/today";
import { linkHref } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";

/**
 * The top of a person's page: their money in that isn't linked yet (`waitingFrom`), loud, because what they owe you
 * takes off only what's linked. The heading adds up every waiting payment ("$35.00 Sam sent isn't counted yet ·
 * 2 payments"); with one, it says where it came from. When it's more than they owe (`waitingSum`), it says so and
 * what's left to do: link it to purchases they weren't on yet, or keep it as income. Then one line per payment,
 * newest first, with Link, which goes where Link goes for that payment anywhere (`linkHref`: its To review card while
 * it asks there, else the Link sheet). Nothing waiting: nothing shown (amber only when something waits for you).
 */
export function PersonWaiting({ waiting, first, owesYou, back }: { waiting: MoneyIn[]; first: string; owesYou: number; back: string }) {
  const tab = useTabView();
  const thisYear = useThisYear();
  if (waiting.length === 0) return null;
  const sum = waitingSum(waiting, owesYou);
  const only = waiting.length === 1 ? waiting[0] : undefined;
  return (
    <section aria-labelledby="waiting-to-link" data-testid="person-waiting" className="flex flex-col gap-2 rounded-xl border border-attention/25 bg-attention-soft py-3 pr-2 pl-4">
      <h2 id="waiting-to-link" data-testid="waiting-total" className="pr-2 font-semibold">
        <Money cents={sum.total} className="text-attention" /> {first} sent isn&apos;t counted yet
        {sum.count > 1 && <span className="font-normal text-muted-foreground"> · {formatCount(sum.count)} payments</span>}
      </h2>
      <p className="pr-2 text-caption text-muted-foreground">
        {only ? `${fromWords(only, first, thisYear)}. ` : ""}
        It isn&apos;t taken off what {first} owes until you say what it was for.
      </p>
      {sum.over > 0 && (
        <p data-testid="waiting-over" className="pr-2 text-caption font-medium text-attention">
          {first} has sent {formatCents(sum.over)} more than {first} owes you. Link it to purchases {first} wasn&apos;t on yet, or keep it as income.
        </p>
      )}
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
              <span className="truncate text-caption text-muted-foreground">
                {m.account}
                {m.note ? ` · “${m.note}”` : ""}
              </span>
            </span>
            <Link
              href={linkHref(tab, m.id, back)}
              aria-label={`Link the ${formatCents(m.left)} from ${first}, ${formatDay(m.date, thisYear)}`}
              // A quiet pill: one per payment, so none of them is the page's one main (ink) button.
              className="tap press inline-flex h-11 shrink-0 items-center rounded-full border bg-card px-4 text-caption font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              Link
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
