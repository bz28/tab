"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isCurrent } from "@/components/app-shell/nav";
import { notSaved, reviewQueue } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { countOf } from "@/lib/counts";

/** "1 answer", "13 answers". */
export const answers = (n: number) => countOf(n, "answer");

/**
 * The one fact To review's answers need wherever you look: they aren't saved yet. Shown on every screen while any
 * answer waits, except To review itself (its own header says so) and Home (its review bar leads with it): above the
 * tabs on a phone, at the top of the screen on a laptop. The words open To review where you left off; Save saves
 * them all at once (To review shows what it saved, with Undo). It saves nothing by itself, and every number on the screen stays what's
 * saved. On a phone, what sits above the tabs moves up for it (`--bottom-bars`, in globals.css).
 */
export function UnsavedBar() {
  const tab = useTabView();
  const pathname = usePathname();
  const count = notSaved(reviewQueue(tab)).length;
  if (count === 0 || pathname === "/" || isCurrent("/review", pathname)) return null;
  return (
    <section
      aria-label="Answers not saved yet"
      data-testid="unsaved-bar"
      data-unsaved-bar
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex h-13 items-center gap-3 border-t border-attention/25 bg-attention-soft px-4 md:static md:z-auto md:mb-6 md:h-auto md:rounded-xl md:border md:py-2 md:pr-2 md:pl-4"
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-attention" />
      <Link href="/review" className="hit min-w-0 flex-1 truncate text-caption font-medium text-attention underline-offset-4 hover:underline">
        <span data-testid="unsaved-count">{answers(count)}</span> not saved yet
      </Link>
      <Link
        href="/review?save=1"
        data-testid="unsaved-save"
        className="tap press inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 text-caption font-semibold text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Save
      </Link>
    </section>
  );
}
