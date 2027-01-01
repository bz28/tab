"use client";

import { GitCompareArrows } from "lucide-react";
import { useState } from "react";

import { useNow } from "@/lib/use-now";

import { Avatar } from "@/components/avatar";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, rowById } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/counts";

/**
 * Two or more payments could be the same money as this one, so Tab won't
 * guess: you pick which (or neither). A pick pairs the two (`pickTie`), so the
 * same money counts once; neither leaves both counting. The candidates come
 * from transfer pairing, worked out on every load. In To review the answer is
 * a draft (`onAnswer`); on a payment's own screen it saves at once (`onDone`).
 * The main button is never disabled: pressed with nothing picked, it says what to do.
 */
type TieCardProps = {
  rowId: string;
  onDone?: (message: string, entryId: string | null) => void;
  onAnswer?: (answer: Change) => void;
  /** The match a draft picked. */
  initial?: string | null;
};

export function TieCard(props: TieCardProps) {
  const bank = rowById(useTabView(), props.rowId);
  // The row's own tie: To review lists only ties from your start date on, but a row from before Tab keeps its tie to pick here (G10).
  const candidates = bank?.tie;
  if (!bank || !candidates) return null;
  return <TieAsk {...props} bank={bank} candidates={candidates} />;
}

function TieAsk({
  rowId,
  onDone,
  onAnswer,
  initial = null,
  bank,
  candidates,
}: TieCardProps & { bank: NonNullable<ReturnType<typeof rowById>>; candidates: string[] }) {
  const thisYear = useThisYear();
  const tab = useTabView();
  const store = useTabStore();
  const [pick, setPick] = useState<string | null>(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const row = bank.row;

  const save = async (choice: string | null) => {
    const answer: Change = { kind: "pickTie", rowId, pick: choice };
    if (onAnswer) return onAnswer(answer);
    setSaving(true);
    const outcome = await store.change(answer);
    setSaving(false);
    if (!outcome.ok) return setError(outcome.error);
    const picked = choice ? rowById(tab, choice) : undefined;
    onDone?.(picked ? `Paired with ${picked.row.name}: the same money, counted once.` : `${row.name} counts on its own.`, outcome.entry?.id ?? null);
  };
  // The main button answers with the match you tapped so far, even a moment ago (`useNow`).
  const pair = useNow(() => (pick ? void save(pick) : setError("Pick one, or tap Neither.")));
  const out = row.amount < 0;

  return (
    <section aria-labelledby={`tie-${rowId}`} data-testid="tie-card" tabIndex={-1} className="flex outline-none flex-col gap-4 rounded-2xl bg-attention-soft/70 p-4">
      <div className="flex flex-col gap-1">
        <h2 id={`tie-${rowId}`} className="flex items-center gap-2 font-semibold">
          <GitCompareArrows className="size-4 text-attention" aria-hidden />
          Which payment is this the same money as?
        </h2>
        <p className="text-caption text-muted-foreground">
          {accountLabel(bank)} {out ? "sent" : "got"} <Money cents={Math.abs(row.amount)} className="font-medium text-foreground" /> on{" "}
          {formatDay(bank.date, thisYear, { weekday: true })} (<span className="font-medium text-foreground">{row.name}</span>). {formatCount(candidates.length)} payments could be the same money,
          so Tab won&apos;t guess. Pick the one it paid for and it counts once (as a <Term name="transfer" label="transfer" /> where it only moved
          between your accounts), or tap Neither.
        </p>
      </div>
      <div role="radiogroup" aria-label="Possible matches" className="flex flex-col gap-2">
        {candidates.map((id) => {
          const view = rowById(tab, id);
          if (!view) return null;
          const candidate = view.row;
          const checked = pick === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => {
                setPick(id);
                setError("");
              }}
              className={cn(
                "press flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-transparent bg-card p-2 pr-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                checked && "border-positive ring-2 ring-positive",
              )}
            >
              <Avatar name={candidate.name} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{candidate.name}</span>
                <span className="text-caption text-muted-foreground">
                  {accountLabel(view)} · {formatDay(view.date, thisYear, { weekday: true })}
                </span>
              </span>
              <Money cents={candidate.amount} signed className="font-medium" />
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-caption font-medium text-attention">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" disabled={saving} onClick={() => void save(null)}>
          Neither
        </Button>
        <Button aria-busy={saving || undefined} onClick={pair}>
          {onAnswer ? "Same money · Next" : "Same money"}
        </Button>
      </div>
    </section>
  );
}
