"use client";

import { GitCompareArrows } from "lucide-react";
import { useState } from "react";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * Two rows could be the same money as one bank row, so Tab won't guess: you
 * pick which one it paid for (or neither). Picking pairs them through the
 * write path, hiding the bank row as a transfer; the other row counts on its
 * own. The candidates come from the server (transfer pairing, PR 6).
 */
export function TieCard({ rowId, onDone }: { rowId: string; onDone?: (message: string) => void }) {
  const tab = useTabView();
  const store = useTabStore();
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const bank = rowById(tab, rowId);
  const candidates = tab.ties[rowId];
  if (!bank || !candidates) return null;
  const row = bank.row;

  const save = async (choice: string | null) => {
    setSaving(true);
    const outcome = await store.change(
      choice ? { kind: "pairTransfer", hiddenRowId: rowId, countedRowId: choice } : { kind: "review", rowId },
    );
    setSaving(false);
    if (!outcome.ok) return setError(outcome.error);
    const picked = choice ? rowById(tab, choice) : undefined;
    onDone?.(picked ? `Paired with ${picked.row.name}. The ${row.name} row is now a transfer.` : `${row.name} counts on its own.`);
  };

  return (
    <section
      aria-labelledby={`tie-${rowId}`}
      data-testid="tie-card"
      className="flex flex-col gap-4 rounded-xl border border-attention/30 bg-attention-soft/60 p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`tie-${rowId}`} className="flex items-center gap-2 font-semibold">
          <GitCompareArrows className="size-4 text-attention" aria-hidden />
          Which one is the same money?
        </h2>
        <p className="text-caption text-muted-foreground">
          {accountLabel(bank.account)} shows <span className="font-medium text-foreground">{row.name}</span>{" "}
          <Money cents={row.amount} signed className="font-medium text-foreground" /> on {formatDay(bank.date)}.{" "}
          {candidates.length} rows could match, so Tab won&apos;t guess. The one you pick counts; the bank row
          becomes a <Term name="transfer" label="transfer" />.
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
                "flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                checked && "border-primary ring-1 ring-primary",
              )}
            >
              <span className="flex min-w-0 flex-col">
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
