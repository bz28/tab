import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { peopleScreen } from "@/lib/server/labels/sheets";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "People · Tab" };

/** Who owes you: one number per person, as of today (all time). Tap one for where it comes from. */
export default async function PeoplePage() {
  const { total, people } = await peopleScreen();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="People" />
      {people.length === 0 ? (
        <EmptyState title="No one here yet">
          <p>
            Split a row with someone and they show up here, with what you <Term name="paidForOthers" label="paid for them" />{" "}
            and what&apos;s <Term name="owedToYou" label="owed to you" />.
          </p>
        </EmptyState>
      ) : (
        <section aria-labelledby="owed" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 px-1">
            <h2 id="owed" className="text-caption font-medium text-muted-foreground">
              <Term name="owedToYou" /> · today
            </h2>
            <span data-testid="people-total" className="text-title font-semibold">
              <Money cents={total} />
            </span>
          </div>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {people.map((p) => (
              <li key={p.person}>
                <Link href={`/people/${p.person}`} data-testid="person" className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-caption font-semibold" aria-hidden>
                    {p.name.slice(0, 1)}
                  </span>
                  <span className="flex-1 font-medium">{p.name}</span>
                  {p.owesYou === 0 ? (
                    <span className="text-caption text-muted-foreground">settled</span>
                  ) : (
                    <span className={cn("flex flex-col items-end", p.owesYou > 0 && "text-attention")}>
                      <Money cents={p.owesYou} className="font-medium" />
                      <span className="text-caption">{p.owesYou > 0 ? "owes you" : "you owe"}</span>
                    </span>
                  )}
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
