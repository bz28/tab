"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SAVE_CHANGES_NUMBERS } from "@/lib/labels/words";
import { useThisYear } from "@/lib/tab/today";
import type { DraftView } from "@/lib/labels/drafts";
import type { TabView } from "@/lib/tab/screen";
import { draftLine, needs } from "@/lib/tab/review";
import { rowById } from "@/lib/tab/views";
import { undoOfSave, type TabStore } from "@/lib/tab/store";

/**
 * A payment's answer from To review, not saved yet, on its own screen: what you answered, with Save (this one,
 * through the same Save as the summary) and Discard (it's To do again). Both say so with Undo. The numbers on the
 * screen stay what's saved until you save. An answer whose payment changed since is looked at again in To review, on
 * its card, never saved or discarded from here.
 */
export function RowDraft({
  tab,
  store,
  draft,
  say,
  fail,
}: {
  tab: TabView;
  store: TabStore;
  draft: DraftView;
  say: (text: string, undoWith?: () => Promise<{ ok: true } | { ok: false; error: string }>) => void;
  fail: (text: string) => void;
}) {
  const thisYear = useThisYear();
  const [busy, setBusy] = useState(false);
  const { rowId } = draft;
  const what = draftLine(tab, rowId, draft.draft, thisYear)?.what ?? null;
  const look = draft.status === "look";
  // A payback on a share only another answer's split makes can't stand alone: it's saved with that answer, from the
  // summary, which checks the two together (the same rule, `needs`). Here, Save is only ever this one answer: one unit,
  // all or nothing.
  const together = needs(tab, draft.draft).map((id) => rowById(tab, id)?.row.name ?? "a purchase");

  const save = async () => {
    setBusy(true);
    const run = await store.confirm([rowId]);
    setBusy(false);
    if ("failed" in run) return fail(run.failed);
    if (!run.confirmed.includes(rowId)) return fail(run.refused.find((r) => r.rowId === rowId)?.error ?? "That couldn't be saved. Try again");
    say("Saved", undoOfSave(store, run, [{ rowId, draft: draft.draft }]));
  };
  const discard = async () => {
    const result = await store.clearDraft(rowId);
    if (!result.ok) return fail(result.error);
    // Undo puts it back exactly as it was answered: if the payment changes in those seconds, it asks you to look again.
    say("Discarded", () => store.saveDraft(rowId, draft.draft, draft.seen));
  };

  return (
    <div role="group" aria-label="Your answer, not saved yet" data-testid="row-draft" className="flex flex-col gap-3 rounded-2xl bg-attention-soft/70 p-4">
      <p className="text-caption">
        {look ? (
          <>
            <span className="font-medium">Look again.</span> {draft.why}
          </>
        ) : (
          <>
            <span className="font-medium">You answered: {what ?? "a category"}.</span> Not saved yet. {SAVE_CHANGES_NUMBERS}
            {together.length > 0 && <> It pays a share your answer on {together.join(" and ")} makes, so they save together, from To review.</>}
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {look ? (
          <Button asChild>
            <Link href={`/review?row=${encodeURIComponent(rowId)}`}>Look at it</Link>
          </Button>
        ) : together.length > 0 ? (
          <Button asChild data-testid="row-draft-together">
            <Link href="/review?summary=1">Save them together</Link>
          </Button>
        ) : (
          <Button data-testid="row-draft-save" aria-busy={busy || undefined} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        )}
        {!look && (
          <Button data-testid="row-draft-discard" variant="secondary" onClick={() => void discard()}>
            Discard
          </Button>
        )}
      </div>
    </div>
  );
}
