"use client";

import { Check } from "lucide-react";
import Link from "next/link";

import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { peopleList } from "@/lib/labels/sheets";
import { useTabView } from "@/lib/tab/store";
import { formatDay, rowDate } from "@/lib/tab/views";

type Balance = { person: string; name: string; owesYou: number };

/** To review at zero: what's done, where friends stand, and where to go next. */
export function CaughtUp() {
  const tab = useTabView();
  const { total, people } = peopleList(tab.state);
  const last = tab.rows.reduce((day, v) => (v.row.removed || rowDate(v.row) <= day ? day : rowDate(v.row)), "");
  return (
    <div data-slot="empty-state" className="flex flex-col items-center gap-3 py-16 text-center">
      <span aria-hidden className="flex size-18 items-center justify-center rounded-full bg-positive text-white">
        <Check className="size-8" strokeWidth={2.5} />
      </span>
      <p className="hero text-[2.25rem] leading-tight">All caught up</p>
      <div className="flex max-w-80 flex-col gap-1 text-muted-foreground">
        <p>{last ? `Everything through ${formatDay(last)} is labeled.` : "Everything is labeled."}</p>
        <OwedLines people={people} total={total} />
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <Button asChild>
          <Link href="/activity">See all rows</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/people">People</Link>
        </Button>
      </div>
    </div>
  );
}

const first = (name: string) => name.split(" ")[0] ?? name;

/**
 * Where friends stand today: Home's Owed to you (the ledger's net balance),
 * then each person with their own balance. No sums made here, so a name is
 * never put next to someone else's money.
 */
export function OwedLines({ people, total }: { people: Balance[]; total: number }) {
  const owe = people.filter((p) => p.owesYou > 0);
  const owed = people.filter((p) => p.owesYou < 0);
  if (owe.length === 0 && owed.length === 0) return <p>No one owes you anything.</p>;
  return (
    <>
      <p>
        Owed to you today:{" "}
        <span data-testid="caught-up-owed" className="font-medium text-foreground">
          <Money cents={total} wholeDollars />
        </span>
      </p>
      {owe.length > 0 && (
        <p>
          {owe.map((p, i) => (
            <span key={p.person}>
              {i > 0 && " · "}
              {first(p.name)} owes you <Money cents={p.owesYou} wholeDollars />
            </span>
          ))}
        </p>
      )}
      {owed.length > 0 && (
        <p>
          {owed.map((p, i) => (
            <span key={p.person}>
              {i > 0 && " · "}
              You owe {first(p.name)} <Money cents={-p.owesYou} wholeDollars />
            </span>
          ))}
        </p>
      )}
    </>
  );
}
