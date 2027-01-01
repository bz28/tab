"use client";

import { Clock } from "lucide-react";
import { useRef, useState } from "react";

import type { RowChange } from "@/components/activity/row-sections";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, rowById } from "@/lib/tab/views";

/**
 * D15: a pending row you paired as the same money, that the bank dropped, could have posted as this row (`postedAs`):
 * the same account, days after, the pending amount up to a tip more, whatever the bank's words. Tab won't guess, so
 * until you answer both count, each marked "counts twice" (as a tie leaves both counting). Posted as
 * this one: it takes the pending row's place in the pair, counted once. Not this one: kept apart, not asked again. In
 * To review the answer is a draft (`onAnswer`); on a payment's screen it saves at once with Undo (`onChange`).
 */
type PostedAsCardProps = {
  /** The posted row the question sits on. */
  rowId: string;
  onAnswer?: (answer: Change) => void;
  onChange?: RowChange;
};

export function PostedAsCard({ rowId, onAnswer, onChange }: PostedAsCardProps) {
  const tab = useTabView();
  const store = useTabStore();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const posted = rowById(tab, rowId);
  const pendingId = posted?.postedAs?.[0];
  const pending = pendingId ? rowById(tab, pendingId) : undefined;
  if (!posted || !pending) return null;
  const otherId = tab.state.pairs[pending.row.id] ?? Object.keys(tab.state.pairs).find((h) => tab.state.pairs[h] === pending.row.id);
  const other = otherId ? rowById(tab, otherId) : undefined;
  const answer = { pendingRowId: pending.row.id, postedRowId: rowId };

  const save = async (change: Change) => {
    if (onAnswer) return onAnswer(change);
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    const outcome = await (onChange ?? store.change)(change);
    busy.current = false;
    setSaving(false);
    if (!outcome.ok) setError(outcome.error);
  };

  return (
    <section aria-labelledby={`posted-as-${rowId}`} data-testid="posted-as-card" tabIndex={-1} className="flex outline-none flex-col gap-4 rounded-2xl bg-attention-soft/70 p-4">
      <div className="flex flex-col gap-1">
        <h2 id={`posted-as-${rowId}`} className="flex items-center gap-2 font-semibold">
          <Clock className="size-4 text-attention" aria-hidden />
          Did it post as this one?
        </h2>
        <p data-testid="posted-as-words">
          <span className="font-medium text-foreground">{accountLabel(pending)}</span>&rsquo;s pending{" "}
          <Money cents={Math.abs(pending.row.amount)} className="font-medium text-foreground" /> was dropped, and this{" "}
          <Money cents={Math.abs(posted.row.amount)} className="font-medium text-foreground" /> could be it.
        </p>
        <p className="text-caption text-muted-foreground">
          {other ? `You paired it with ${other.row.name} as the same money. ` : ""}
          {posted.countsTwice
            ? `Until you say, it counts twice: here and as ${other?.row.name ?? "its pair"}.`
            : `Until you say, it counts here only; ${other?.row.name ?? "its pair"} is hidden behind the pending one.`}{" "}
          It posted as this one and it counts once; Not this one and each counts on its own.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-caption font-medium text-attention">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" disabled={saving} onClick={() => void save({ kind: "notPostedAs", ...answer })}>
          Not this one
        </Button>
        <Button aria-busy={saving || undefined} onClick={() => void save({ kind: "postedAs", ...answer })}>
          {onAnswer ? "It posted as this · Next" : "It posted as this"}
        </Button>
      </div>
    </section>
  );
}
