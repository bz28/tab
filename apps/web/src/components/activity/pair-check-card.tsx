"use client";

import { Scale } from "lucide-react";
import { useRef, useState } from "react";

import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import type { RowChange } from "@/components/activity/row-sections";
import type { Change } from "@/lib/labels/changes";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, rowById } from "@/lib/tab/views";

/**
 * "Still the same money?" about a pair Tab keeps but asks about (`pairChecks`), in To review or on a payment's screen:
 * - D14: the two came to differ in amount (the bank sent a new version of one, or a pending charge posted at another
 *   amount). On the hidden row, with both amounts.
 * - D15: the pending side you paired it with never went through (the bank dropped it a week ago and nothing posted in
 *   its place). On the side still here.
 * Keep paired (it stays paired, counted once) or Not the same money (unpair: each counts on its own). In To review the
 * answer is a draft (`onAnswer`); on a payment's own screen it saves at once through the screen's `onChange`, which
 * says Saved with Undo.
 */
type PairCheckCardProps = {
  /** The row the question sits on: the pair's hidden row (D14), or the side still here (D15). */
  rowId: string;
  onAnswer?: (answer: Change) => void;
  onChange?: RowChange;
};

export function PairCheckCard({ rowId, onAnswer, onChange }: PairCheckCardProps) {
  const tab = useTabView();
  const store = useTabStore();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // One answer at a time: a second tap while the first saves would be planned on the answered pair.
  const busy = useRef(false);
  const here = rowById(tab, rowId);
  const check = here?.pairCheck;
  const hidden = check ? rowById(tab, check.hiddenRowId) : undefined;
  const counted = hidden?.pairedWith ? rowById(tab, hidden.pairedWith) : undefined;
  const dropped = check?.dropped ? rowById(tab, check.dropped.rowId) : undefined;
  if (!here || !check || !hidden || !counted || (check.dropped && !dropped)) return null;
  // The pair is named by its hidden row; an answer from its counted row says so, so To review files it under that card.
  const pair = { hiddenRowId: check.hiddenRowId, ...(rowId !== check.hiddenRowId ? { askedOn: rowId } : {}) };

  const save = async (answer: Change) => {
    if (onAnswer) return onAnswer(answer);
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    const outcome = await (onChange ?? store.change)(answer);
    busy.current = false;
    setSaving(false);
    if (!outcome.ok) setError(outcome.error);
  };
  const side = (view: NonNullable<typeof hidden>, cents: number) => (
    <>
      <span className="font-medium text-foreground">{accountLabel(view)}</span> shows <Money cents={Math.abs(cents)} className="font-medium text-foreground" />
    </>
  );

  return (
    <section aria-labelledby={`pair-check-${rowId}`} data-testid="pair-check-card" tabIndex={-1} className="flex outline-none flex-col gap-4 rounded-2xl bg-attention-soft/70 p-4">
      <div className="flex flex-col gap-1">
        <h2 id={`pair-check-${rowId}`} className="flex items-center gap-2 font-semibold">
          <Scale className="size-4 text-attention" aria-hidden />
          Still the same money?
        </h2>
        {dropped ? (
          <>
            <p data-testid="pair-check-amounts">
              <span className="font-medium text-foreground">{accountLabel(dropped)}</span>&rsquo;s pending{" "}
              <Money cents={Math.abs(dropped.row.amount)} className="font-medium text-foreground" /> never went through.
            </p>
            <p className="text-caption text-muted-foreground">
              You paired it with {here.row.name}&rsquo;s <Money cents={Math.abs(here.row.amount)} /> as the same money. The bank dropped it at least a
              week ago and nothing posted in its place. Keep paired: {here.row.name} counts once, even if the charge posts later. Not the same money:
              each counts on its own.
            </p>
          </>
        ) : (
          <>
            <p data-testid="pair-check-amounts">
              {side(hidden, check.hidden)}, {side(counted, check.counted)}.
            </p>
            <p className="text-caption text-muted-foreground">
              {hidden.row.name} and {counted.row.name} were paired as the same money, so it counts once. Their amounts differ now, so Tab
              asks rather than guess. Keep paired and it still counts once; Not the same money and each counts on its own.
            </p>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-caption font-medium text-attention">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" disabled={saving} onClick={() => void save({ kind: "unpair", ...pair })}>
          Not the same money
        </Button>
        <Button
          aria-busy={saving || undefined}
          onClick={() => void save({ kind: "keepPair", ...pair, amounts: { hidden: check.hidden, counted: check.counted } })}
        >
          {onAnswer ? "Keep paired · Next" : "Keep paired"}
        </Button>
      </div>
    </section>
  );
}
