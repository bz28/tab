"use client";

import { GitCompareArrows } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * Two or more rows could be the same money as this one, so Tab won't guess:
 * you pick which (or neither). The pick goes through the write
 * path (`pickTie`): a pick pairs the two, so the same money counts once; neither leaves
 * both counting. The candidates come from transfer pairing, worked out on
 * every load.
 */
export function TieCard({ rowId, onDone }: { rowId: string; onDone?: (message: string, entryId: string | null) => void }) {
  const tab = useTabView();
  const store = useTabStore();
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const bank = rowById(tab, rowId);
  // The row's own tie: To review lists only ties from your start date on, but a row from before Tab keeps its tie to pick here (G10).
  const candidates = bank?.tie;
  if (!bank || !candidates) return null;
  const row = bank.row;

  const save = async (choice: string | null) => {
    setSaving(true);
    const outcome = await store.change({ kind: "pickTie", rowId, pick: choice });
    setSaving(false);
    if (!outcome.ok) return setError(outcome.error);
    const picked = choice ? rowById(tab, choice) : undefined;
    onDone?.(picked ? `Paired with ${picked.row.name}: the same money, counted once.` : `${row.name} counts on its own.`, outcome.entry?.id ?? null);
  };

  return (
    <section
      aria-labelledby={`tie-${rowId}`}
      data-testid="tie-card"
      className="flex flex-col gap-4 rounded-2xl bg-attention-soft/70 p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`tie-${rowId}`} className="flex items-center gap-2 font-semibold">
          <GitCompareArrows className="size-4 text-attention" aria-hidden />
          Which one is the same money?
        </h2>
        <p className="text-caption text-muted-foreground">
          {accountLabel(bank.account)} shows <span className="font-medium text-foreground">{row.name}</span>{" "}
          <Money cents={row.amount} signed className="font-medium text-foreground" /> on {formatDay(bank.date)}.{" "}
          {candidates.length} rows could be the same money, so Tab won&apos;t guess. Pick one and the same money counts
          once (as a <Term name="transfer" label="transfer" /> where it only moved between your accounts).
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
              onClick={() => setPick(id)}
              className={cn(
                "press flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-transparent bg-card p-2 pr-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                checked && "border-positive ring-2 ring-positive",
              )}
            >
              <Avatar name={candidate.name} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{candidate.name}</span>
                <span className="text-caption text-muted-foreground">
                  {accountLabel(view.account)} · {formatDay(view.date)}
                </span>
              </span>
              <Money cents={candidate.amount} signed className="font-medium" />
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" disabled={saving} onClick={() => save(null)}>
          Neither
        </Button>
        <Button disabled={!pick || saving} onClick={() => save(pick)}>
          Pair them
        </Button>
      </div>
    </section>
  );
}
