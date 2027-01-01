"use client";

import Link from "next/link";

import { answers } from "@/components/app-shell/unsaved-bar";
import { SAVE_CHANGES_NUMBERS } from "@/lib/labels/words";
import { draftPeople, notSaved, reviewQueue } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";

/**
 * On a person's page: how many of To review's answers not saved yet are about them (a split with them, a payback
 * from them or of their shares), with Save. Their numbers above stay what's saved until you save.
 */
export function PersonUnsaved({ personId, first }: { personId: string; first: string }) {
  const tab = useTabView();
  const count = notSaved(reviewQueue(tab)).filter((c) => c.draft && draftPeople(tab.state.ledger, c.draft.draft).includes(personId)).length;
  if (count === 0) return null;
  return (
    <section aria-label={`Answers about ${first} not saved yet`} data-testid="person-unsaved" className="flex items-center gap-3 rounded-xl border border-attention/25 bg-attention-soft py-2 pr-2 pl-4">
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-attention" />
      <p className="min-w-0 flex-1 text-caption font-medium text-attention">
        {answers(count)} about {first} not saved yet. {SAVE_CHANGES_NUMBERS}
      </p>
      <Link
        href="/review?save=1"
        className="tap press inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 text-caption font-semibold text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Save
      </Link>
    </section>
  );
}
