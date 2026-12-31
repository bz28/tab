"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { plainKey } from "@/components/review/parts";
import { reviewBar } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";

/**
 * Home's review bar: the queue's own count (the same number as the nav and
 * To review's header), how many of those are drafted and wait for Confirm,
 * about how long the rest take, and how many look like splits. Drafts never
 * count, so Home's numbers above are what's confirmed. Start (or R on a
 * laptop) opens To review where you left off; Confirm N opens its summary.
 * Hidden at 0.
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
  const waiting = bar.toDo + bar.look;
  const details = [
    bar.drafted > 0 ? `${bar.drafted} drafted, not counted until you confirm` : null,
    waiting > 0 ? `About ${bar.minutes === 1 ? "1 minute" : `${bar.minutes} minutes`}` : null,
    bar.splits > 0 ? `${bar.splits} ${bar.splits === 1 ? "looks" : "look"} like ${bar.splits === 1 ? "a split" : "splits"}` : null,
  ].filter(Boolean);
  return (
    <section aria-label="To review" data-testid="review-bar" className="flex items-center gap-4 rounded-[20px] bg-primary px-5 py-4 text-primary-foreground md:px-7 md:py-6">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-title font-semibold">
          <span data-testid="to-review">{bar.left}</span> to review
        </p>
        <p data-testid="review-bar-details" className="text-caption text-primary-foreground/75">
          {details.join(" · ")}
        </p>
      </div>
      <span aria-hidden className="hidden items-center gap-1.5 text-caption text-primary-foreground/70 md:inline-flex">
        or press
        <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-primary-foreground/30 px-1 font-sans text-[0.6875rem]">R</kbd>
      </span>
      <Link
        href="/review"
        className="tap press inline-flex h-11 shrink-0 items-center gap-0.5 rounded-full bg-background px-5 font-semibold text-foreground outline-none hover:bg-background/90 focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        {waiting === 0 ? `Confirm ${bar.drafted}` : bar.drafted > 0 ? "Resume" : "Start"}
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </section>
  );
}
