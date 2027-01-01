"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Money } from "@/components/money";
import { onlyDrafted } from "@/lib/labels/lists";
import { openShares, type OpenShare } from "@/lib/labels/sheets";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { draftCardFor, plannedState } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { cn } from "@/lib/utils";

export type ShareKey = OpenShare["share"];
export const keyOf = (s: ShareKey) => JSON.stringify(s);

/**
 * Someone's shares drafted in To review and not saved at all (`onlyDrafted`): they show in a person's sheets, marked,
 * but nothing pays or covers them until they're saved (a settlement would point at a share that doesn't exist yet).
 */
export function useDrafted(person: string): OpenShare[] {
  const tab = useTabView();
  return useMemo(() => (openShares(plannedState(tab)).find((p) => p.person === person)?.shares ?? []).filter((s) => onlyDrafted(tab.state, s.share)), [tab, person]);
}

/**
 * What the shares you tick have open, in whole cents; none ticked: `all`. The amount a person's sheet starts at
 * (Another way, I covered it) until you type one.
 */
export function tickedOpen(picked: readonly ShareKey[], shares: readonly OpenShare[], all: number): number {
  return picked.length ? picked.reduce((sum, p) => sum + (shares.find((c) => keyOf(c.share) === keyOf(p))?.open ?? 0), 0) : all;
}

/** What the sheet does to a share, in its own words: Paid me back pays it, I covered it covers it (never "pay" there). */
export type SheetDoes = "paid" | "covered";

/**
 * A share only drafted in To review can't be paid (or covered) here yet: says so in the sheet's own verb, and opens
 * the card whose draft makes it. `alert` when it answers a tap; a plain line when it's explaining the list.
 */
export function DraftedNote({ first, share, does, alert = false }: { first: string; share: OpenShare | undefined; does: SheetDoes; alert?: boolean }) {
  const tab = useTabView();
  if (!share) return null;
  const ref = "rowId" in share.share ? share.share : null;
  return (
    <p role={alert ? "alert" : undefined} className={cn("text-caption", alert ? "font-medium text-attention" : "text-muted-foreground")}>
      {first}&apos;s share of {share.what} is drafted in To review, not saved yet, so it can&apos;t be {does} here.{" "}
      {ref && (
        <Link
          href={`/review?row=${encodeURIComponent(draftCardFor(tab, ref))}`}
          className="hit rounded-md font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          Open in To review
        </Link>
      )}
    </p>
  );
}

/**
 * The shares a person's sheet can cover, to tick: none ticked covers the oldest first (the ledger's `spreadOver`),
 * ticked ones in the order ticked. One list for a payment another way and for I covered it. A drafted share can't be
 * ticked: tapping it says why.
 */
export function ShareTicks({
  first,
  shares,
  drafted,
  picked,
  onPick,
  does,
}: {
  first: string;
  does: SheetDoes;
  shares: readonly OpenShare[];
  drafted: readonly OpenShare[];
  picked: readonly ShareKey[];
  onPick: (picked: ShareKey[]) => void;
}) {
  const thisYear = useThisYear();
  // The drafted share you tapped: why it can't be ticked (cleared by any other tap).
  const [blocked, setBlocked] = useState<OpenShare | null>(null);
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-caption text-muted-foreground">{picked.length ? "Covers what you ticked, in order" : "Covers their oldest shares first, or tick which"}</legend>
      <ul className="flex max-h-[14rem] flex-col divide-y overflow-y-auto">
        {shares.map((s) => {
          const on = picked.some((p) => keyOf(p) === keyOf(s.share));
          const isDrafted = drafted.some((d) => keyOf(d.share) === keyOf(s.share));
          return (
            <li key={keyOf(s.share)}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => {
                  setBlocked(isDrafted && !on ? s : null);
                  if (!isDrafted || on) onPick(on ? picked.filter((p) => keyOf(p) !== keyOf(s.share)) : [...picked, s.share]);
                }}
                className="tap flex min-h-12 w-full items-center gap-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border", on ? "border-positive bg-positive text-white" : "bg-card")}>
                  {on && <Check className="size-4" strokeWidth={3} />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{s.what}</span>
                  {s.date && <span className="text-caption text-muted-foreground">{formatDay(s.date, thisYear, { weekday: true })}</span>}
                  {isDrafted && <span className="text-caption font-medium text-attention">Drafted in To review</span>}
                </span>
                {s.open > 0 && <Money cents={s.open} className="tabular-nums text-muted-foreground" />}
              </button>
            </li>
          );
        })}
      </ul>
      {blocked && <DraftedNote first={first} share={blocked} does={does} alert />}
    </fieldset>
  );
}
