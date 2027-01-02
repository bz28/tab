"use client";

import { carryOver, ME } from "@tab/ledger";
import { Clock } from "lucide-react";
import { useState } from "react";

import { useNow } from "@/lib/use-now";

import { MerchantTile } from "@/components/avatar";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { formatCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, rowById } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/counts";

/**
 * The bank swapped two or more pending charges, each with your labels, for one
 * charge that posted and didn't say which it replaced (E4). Tab won't guess:
 * you pick, and that charge's split moves to the posted one. Once you pick,
 * the card shows the split as it will be at the posted amount (the ledger's
 * own `carryOver`, the same math the write path runs). Neither keeps the
 * posted charge as it is. In To review the answer is a draft (`onAnswer`); on
 * a payment's own screen it saves at once. The main button is never disabled.
 */
type PendingPickCardProps = {
  rowId: string;
  onDone?: (message: string, entryId: string | null) => void;
  onAnswer?: (answer: Change) => void;
  /** The pending charge a draft picked. */
  initial?: string | null;
};

export function PendingPickCard(props: PendingPickCardProps) {
  const tab = useTabView();
  const posted = rowById(tab, props.rowId);
  const candidates = tab.pendingPicks[props.rowId];
  if (!posted || !candidates) return null;
  return <PendingPickAsk {...props} posted={posted} candidates={candidates} />;
}

function PendingPickAsk({
  rowId,
  onDone,
  onAnswer,
  initial = null,
  posted,
  candidates,
}: PendingPickCardProps & { posted: NonNullable<ReturnType<typeof rowById>>; candidates: string[] }) {
  const thisYear = useThisYear();
  const tab = useTabView();
  const store = useTabStore();
  const [pick, setPick] = useState<string | null>(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const row = posted.row;
  const nameOf = (id: string) => (id === ME ? "you" : firstName(tab.state.ledger.people.find((p) => p.id === id)?.name ?? "someone"));
  // Per pending row: paired with a row that counts in its place (the sync turned the pair around, D15), this charge and
  // that row both count until you pick. Said for that pair, not the row as a whole.
  const twice = candidates.flatMap((pending) => {
    const live = tab.state.pairs[pending];
    const liveView = live ? rowById(tab, live) : undefined;
    return liveView ? [{ pending, live: liveView.row.name }] : [];
  });
  const pendingName = (id: string) => rowById(tab, id)?.row.name ?? "charge";
  // The split as it will be on the posted charge, worked out by the ledger exactly as the move would.
  const moved = pick ? carryOver(tab.state.ledger, pick, rowId) : null;
  const shares = moved?.ok ? (moved.value.ledger.labels[rowId]?.shares ?? []) : [];

  const save = async (choice: string | null) => {
    if (onAnswer) return onAnswer(choice ? { kind: "carryOver", fromRowId: choice, toRowId: rowId } : { kind: "review", rowId });
    setSaving(true);
    const outcome = choice ? await store.pickPending({ postedRowId: rowId, pendingRowId: choice }) : await store.change({ kind: "review", rowId });
    setSaving(false);
    if (!outcome.ok) return setError(outcome.error);
    onDone?.(choice ? `${row.name}: your split moved from the pending charge.` : `${row.name} keeps its own split.`, outcome.entry?.id ?? null);
  };
  // The main button answers with the pending charge you tapped so far, even a moment ago (`useNow`).
  const move = useNow(() => (pick ? void save(pick) : setError("Pick one, or tap Neither.")));

  return (
    <section aria-labelledby={`pending-pick-${rowId}`} data-testid="pending-pick-card" tabIndex={-1} className="flex outline-none flex-col gap-4 rounded-2xl bg-attention-soft/70 p-4">
      <div className="flex flex-col gap-1">
        <h2 id={`pending-pick-${rowId}`} className="flex items-center gap-2 font-semibold">
          <Clock className="size-4 text-attention" aria-hidden />
          {row.name} charged {formatCents(Math.abs(row.amount))}. {candidates.length === 1 ? "Was it this pending charge?" : "Which tab was it?"}
        </h2>
        <p className="text-caption text-muted-foreground">
          {accountLabel(posted)}, {formatDay(posted.date, thisYear, { weekday: true })}. The bank dropped {candidates.length === 1 ? "a" : formatCount(candidates.length)}{" "}
          <Term name="pending" label="pending" /> {candidates.length === 1 ? "charge" : "charges"} that could have become this one without its split coming
          along, so Tab won&apos;t guess. Pick one and its split comes with it.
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
              onClick={() => {
                setPick(id);
                setError("");
              }}
              className={cn(
                "press flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-transparent bg-card p-2 pr-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                checked && "border-positive ring-2 ring-positive",
              )}
            >
              <MerchantTile name={view.row.name} logoUrl={view.row.logoUrl} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{view.row.name}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
                  pending · {formatDay(view.date, thisYear, { weekday: true })}
                  <RowBadge badge={people > 1 ? { kind: "split", people } : { kind: "justMe" }} />
                </span>
              </span>
              <Money cents={view.row.amount} signed className="shrink-0 font-medium" />
            </button>
          );
        })}
      </div>
      {twice.map(({ pending, live }) => (
        <p key={pending} data-testid="counts-twice-words" className="text-caption font-medium text-attention">
          Until you pick, it counts twice: here and as {live}, which you paired with the pending {pendingName(pending)}.
        </p>
      ))}
      {shares.length > 0 && (
        <p data-testid="moved-shares" className="text-caption">
          <span className="text-muted-foreground">At {formatCents(Math.abs(row.amount))}, its split is: </span>
          <span className="font-medium tabular-nums">{shares.map((s) => `${nameOf(s.person)} ${formatCents(Math.abs(s.amount))}`).join(", ")}</span>
        </p>
      )}
      {error && (
        <p role="alert" className="text-caption font-medium text-attention">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" disabled={saving} onClick={() => void save(null)}>
          Neither
        </Button>
        <Button aria-busy={saving || undefined} onClick={move}>
          {onAnswer ? "That one · Next" : "That one"}
        </Button>
      </div>
    </section>
  );
}
