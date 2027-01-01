"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { plainKey } from "@/components/review/parts";
import { WHAT_COUNTS } from "@/lib/labels/words";
import { reviewBar } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { cn } from "@/lib/utils";
import { countOf, formatCount } from "@/lib/counts";

/**
 * Home's review bar. With answers not saved yet it leads with them, "13 not saved yet · 17 to do", with Save (one
 * tap: it saves them, and To review shows what it saved) and Resume; otherwise "N to review", the queue's own count (the same number as the nav and To
 * review's header), with about how long the cards take and how many look like splits. Answers not saved yet never
 * count, so Home's numbers above are what's saved. Resume or Start (or R on a laptop) opens To review where you left
 * off. Hidden at 0.
 */
export function ReviewBar() {
  const tab = useTabView();
  const router = useRouter();
  const bar = reviewBar(tab);
  const shown = bar.left > 0;
  useEffect(() => {
    if (!shown) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "r" || !plainKey(event)) return;
      event.preventDefault();
      router.push("/review");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown, router]);
  if (!shown) return null;
  // Answers not saved yet (some may need another look), and the cards with no answer yet: together, every card left.
  const unsaved = bar.drafted + bar.look;
  const waiting = bar.toDo + bar.look;
  const details = [
    bar.look > 0 ? `${formatCount(bar.look)} to look at again` : null,
    waiting > 0 ? `About ${countOf(bar.minutes, "minute")}` : null,
    bar.splits > 0 ? `${formatCount(bar.splits)} ${bar.splits === 1 ? "looks" : "look"} like ${bar.splits === 1 ? "a split" : "splits"}` : null,
  ].filter(Boolean);
  const pill = "tap press inline-flex h-11 shrink-0 items-center gap-0.5 rounded-full px-5 font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring";
  return (
    <section aria-label="To review" data-testid="review-bar" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[20px] bg-primary px-5 py-4 text-primary-foreground md:px-7 md:py-6">
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <p className="text-title font-semibold">
          {unsaved > 0 ? (
            <>
              <span data-testid="not-saved">{formatCount(unsaved)}</span> not saved yet
              {bar.toDo > 0 && <span className="font-normal text-primary-foreground/80"> · {formatCount(bar.toDo)} to do</span>}
            </>
          ) : (
            <>
              <span data-testid="to-review">{formatCount(bar.left)}</span> to review
            </>
          )}
        </p>
        {details.length > 0 && (
          <p data-testid="review-bar-details" className="text-caption text-primary-foreground/75">
            {details.join(" · ")}
          </p>
        )}
        {/* Home's numbers already hold these payments as the bank labeled them: said once, the same words everywhere. */}
        <p data-testid="what-counts" className="text-caption text-primary-foreground/75">
          {WHAT_COUNTS}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span aria-hidden className="mr-2 hidden items-center gap-1.5 text-caption text-primary-foreground/70 md:inline-flex">
          or press
          <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-primary-foreground/30 px-1 font-sans text-[0.6875rem]">R</kbd>
        </span>
        {waiting > 0 && (
          <Link href="/review" className={cn(pill, unsaved > 0 ? "border border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10" : "bg-background text-foreground hover:bg-background/90")}>
            {unsaved > 0 ? "Resume" : "Start"}
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        )}
        {unsaved > 0 && (
          <Link href="/review?save=1" data-testid="review-bar-save" className={cn(pill, "bg-background text-foreground hover:bg-background/90")}>
            Save
          </Link>
        )}
      </div>
    </section>
  );
}
