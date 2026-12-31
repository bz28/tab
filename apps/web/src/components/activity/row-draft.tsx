"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { yearIn } from "@/lib/dates";
import type { DraftView } from "@/lib/labels/drafts";
import type { TabView } from "@/lib/server/labels/read";
import { draftLine } from "@/lib/tab/review";
import type { TabStore } from "@/lib/tab/store";

/**
 * A payment's answer from To review, not saved yet, on its own screen: what you answered, with Save (this one,
 * through the same Save as the summary) and Discard (it's To do again). Both say so with Undo. The numbers on the
 * screen stay what's saved until you save. An answer that changed underneath asks you to look again, in To review.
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
  const [busy, setBusy] = useState(false);
  const { rowId } = draft;
  const what = draftLine(tab, rowId, draft.draft, yearIn(new Date()))?.what ?? null;
  const look = draft.status === "look";

  const save = async () => {
    setBusy(true);
    const run = await store.confirm([rowId]);
    setBusy(false);
    if ("failed" in run) return fail(run.failed);
    if (!run.confirmed.includes(rowId)) return fail(run.refused.find((r) => r.rowId === rowId)?.error ?? "That couldn't be saved. Try again");
    const entries = run.entries.map((e) => e.id);
    say("Saved", () => store.undoSave(entries, [{ rowId, draft: draft.draft }]));
  };
  const discard = async () => {
    const result = await store.clearDraft(rowId);
    if (!result.ok) return fail(result.error);
    say("Discarded", () => store.saveDraft(rowId, draft.draft));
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
            <span className="font-medium">You answered: {what ?? "a category"}.</span> Not saved yet, so it doesn&apos;t count until you save it.
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {look ? (
          <Button asChild>
            <Link href={`/review?row=${encodeURIComponent(rowId)}`}>Look at it</Link>
          </Button>
        ) : (
          <Button data-testid="row-draft-save" aria-busy={busy || undefined} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        )}
        <Button data-testid="row-draft-discard" variant="secondary" onClick={() => void discard()}>
          Discard
        </Button>
      </div>
    </div>
  );
}
