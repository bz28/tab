"use client";

import { Clock } from "lucide-react";
import { useState } from "react";

import { MerchantTile } from "@/components/avatar";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { Button } from "@/components/ui/button";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * The bank swapped two or more pending charges, each with your labels, for one
 * posted row and didn't say which it replaced (E4). Tab won't guess: you pick,
 * and that row's labels move to the posted one (`pickPending`, through the
 * write path, with history). Neither keeps the posted row as it is and marks
 * it reviewed. The choices are worked out on every load, never stored.
 */
export function PendingPickCard({ rowId, onDone }: { rowId: string; onDone?: (message: string, entryId: string | null) => void }) {
  const tab = useTabView();
  const store = useTabStore();
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const posted = rowById(tab, rowId);
  const candidates = tab.pendingPicks[rowId];
  if (!posted || !candidates) return null;
  const row = posted.row;

  const save = async (choice: string | null) => {
    setSaving(true);
    const outcome = choice ? await store.pickPending({ postedRowId: rowId, pendingRowId: choice }) : await store.change({ kind: "review", rowId });
    setSaving(false);
    if (!outcome.ok) return setError(outcome.error);
    onDone?.(choice ? `${row.name}: your labels moved from the pending charge.` : `${row.name} keeps its own labels.`, outcome.entry?.id ?? null);
  };

  return (
    <section
      aria-labelledby={`pending-pick-${rowId}`}
      data-testid="pending-pick-card"
      className="flex flex-col gap-4 rounded-2xl bg-attention-soft/70 p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`pending-pick-${rowId}`} className="flex items-center gap-2 font-semibold">
          <Clock className="size-4 text-attention" aria-hidden />
          Which pending charge became this one?
        </h2>
        <p className="text-caption text-muted-foreground">
          {accountLabel(posted.account)} shows <span className="font-medium text-foreground">{row.name}</span>{" "}
          <Money cents={row.amount} signed className="font-medium text-foreground" /> on {formatDay(posted.date)}. The bank
          dropped {candidates.length} <Term name="pending" label="pending" /> charges that could have become it without
          saying which, so Tab won&apos;t guess. Pick one and its labels move to this row.
        </p>
      </div>
      <div role="radiogroup" aria-label="Pending charges" className="flex flex-col gap-2">
        {candidates.map((id) => {
          const view = rowById(tab, id);
          if (!view) return null;
          const checked = pick === id;
          const people = view.labels.shares.length;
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
              <MerchantTile name={view.row.name} logoUrl={view.row.logoUrl} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{view.row.name}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
                  pending · {formatDay(view.date)}
                  <RowBadge badge={people > 1 ? { kind: "split", people } : { kind: "justMe" }} />
                </span>
              </span>
              <Money cents={view.row.amount} signed className="shrink-0 font-medium" />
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
          Move its labels
        </Button>
      </div>
    </section>
  );
}
