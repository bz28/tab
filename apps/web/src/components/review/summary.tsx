"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatMonth } from "@/lib/dates";
import type { WhatChanges } from "@/lib/labels/drafts";
import { useThisYear } from "@/lib/tab/today";
import { SAVE_CHANGES_NUMBERS } from "@/lib/labels/words";
import { readyToSave, SUMMARY_GROUPS, type QueueCard, type SaveLine, type SummaryGroup } from "@/lib/tab/review";
import { useTabStore, useTabView, type ConfirmRun } from "@/lib/tab/store";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/counts";

/** A line Save wrote: what it said, and the answer itself (for Save's Undo, which puts it back as it was). */
export type SavedLine = SaveLine;

/** "Your spend in December 2026 $545.15 → $480.15 · Owed to you … · Alex …": only what moves. */
export function Changes({ changes, nameOf }: { changes: WhatChanges | null; nameOf: (id: string) => string }) {
  if (!changes) return <p data-testid="what-changes" className="text-caption text-muted-foreground">Working out what changes…</p>;
  const items = [
    ...changes.months.map((m) => ({ key: m.month, label: <>Your spend in {formatMonth(m.month)}</>, ...m })),
    ...(changes.owedToYou.before !== changes.owedToYou.after ? [{ key: "owed", label: <Term name="owedToYou" label="Owed to you" />, ...changes.owedToYou }] : []),
    ...changes.people.map((p) => ({ key: p.person, label: <>{nameOf(p.person)} owes you</>, ...p })),
  ];
  if (items.length === 0) return <p data-testid="what-changes" className="text-caption text-muted-foreground">Your totals don&apos;t move: these only label payments.</p>;
  return (
    <ul data-testid="what-changes" className="flex flex-col gap-1.5">
      {items.map((i) => (
        <li key={i.key} className="flex flex-wrap items-baseline justify-between gap-x-3 text-body">
          <span className="text-muted-foreground">{i.label}</span>
          <span className="tabular-nums">
            <Money cents={i.before} className="text-muted-foreground" /> → <Money cents={i.after} className="font-semibold" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The end of a run: every answer not saved yet, grouped by what it does, each with its payment's amount and day (one
 * that changed underneath, or needs a split that does, says why and waits). Tap a line to reopen its card, to change
 * it or Discard it. At the top, what saving changes, worked out on the server exactly as Save will. Save N is the one
 * step: it saves them all (`readyToSave`, the same rule as every Save button) and the screen shows what was saved,
 * with Undo. On a phone Save stays at the bottom of the screen, however long the list.
 */
export function Summary({ queue, onOpen, onSave, busy }: { queue: readonly QueueCard[]; onOpen: (rowId: string) => void; onSave: () => void; busy: boolean }) {
  const tab = useTabView();
  const thisYear = useThisYear();
  const store = useTabStore();
  const [preview, setPreview] = useState<{ ids: string; run: ConfirmRun } | null>(null);
  const nameOf = (id: string) => tab.state.ledger.people.find((p) => p.id === id)?.name.split(" ")[0] ?? "Someone";
  const { lines, going } = readyToSave(tab, queue, thisYear);
  const ids = going.join(",");
  const refused = new Map((preview?.ids === ids ? preview.run.refused : []).map((r) => [r.rowId, r.error]));
  const count = going.filter((id) => !refused.has(id)).length;

  // What saving would change, from the server (the same plan and checks as Save), each time the answers change: at
  // once the first time, then a moment after, keeping the last answer on screen meanwhile.
  const asked = useRef(false);
  useEffect(() => {
    const delay = asked.current ? 150 : 0;
    asked.current = true;
    let live = true;
    const timer = window.setTimeout(() => {
      void store
        .previewConfirm(ids ? ids.split(",") : [])
        .then((run) => live && setPreview({ ids, run }))
        .catch(() => undefined);
    }, delay);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [ids, store]);

  // Cheap, so worked out on each render: a useMemo on `lines` never held (they are rebuilt every render), and the
  // react-hooks lint refuses it.
  const groups = SUMMARY_GROUPS.map((g) => ({ group: g, lines: lines.filter((l) => l.group === g) })).filter((g) => g.lines.length > 0);
  const toDo = queue.filter((c) => !c.draft).length;

  return (
    <div data-testid="review-summary" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading font-semibold tracking-tight">Ready to save</h1>
        <p className="text-muted-foreground">
          {SAVE_CHANGES_NUMBERS} Tap one to change it{toDo > 0 ? `; ${formatCount(toDo)} still ${toDo === 1 ? "waits" : "wait"} to do` : ""}.
        </p>
      </div>

      <section aria-label="What changes" className="flex flex-col gap-3 rounded-[18px] border bg-card p-4 md:p-5">
        <h2 className="text-caption font-semibold text-muted-foreground uppercase">What changes</h2>
        <Changes changes={preview?.run.changes ?? null} nameOf={nameOf} />
      </section>

      <SummaryLines groups={groups} why={(l) => l.blocked ?? refused.get(l.rowId) ?? null} onOpen={onOpen} />

      {/* On a phone Save stays in reach at the bottom of the screen, however long the list; on a laptop it ends the list. */}
      <div className="sticky bottom-0 -mx-4 flex flex-col gap-2 border-t bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <Button data-testid="confirm" size="lg" className="h-13 rounded-full text-title" aria-busy={busy || undefined} onClick={onSave}>
          {busy ? "Saving…" : `Save ${formatCount(count)}`}
        </Button>
      </div>
    </div>
  );
}

/** The summary's lines, grouped: each opens its card; one held back says why. */
function SummaryLines({
  groups,
  why,
  onOpen,
}: {
  groups: { group: SummaryGroup; lines: (SaveLine & { blocked?: string | null })[] }[];
  why: (line: SaveLine & { blocked?: string | null }) => string | null;
  onOpen?: (rowId: string) => void;
}) {
  return (
    <>
      {groups.map(({ group, lines: ls }) => (
        <section key={group} aria-label={group} className="flex flex-col gap-1">
          <h2 className={cn("px-1 text-caption font-semibold", group === "Still no category" ? "text-attention" : "text-muted-foreground")}>
            {group} · {formatCount(ls.length)}
          </h2>
          {group === "Still no category" && onOpen && <p className="px-1 text-caption text-muted-foreground">Tap one to pick its category, or save it as it is.</p>}
          <ul className="flex flex-col divide-y rounded-[18px] border bg-card">
            {ls.map((l) => {
              const reason = why(l);
              return (
                <li key={l.rowId} data-testid="summary-line" data-row-id={l.rowId} className="flex flex-col px-4 py-2.5">
                  {onOpen ? (
                    <button type="button" onClick={() => onOpen(l.rowId)} className="hit w-fit text-left underline-offset-4 hover:underline">
                      {l.words}
                    </button>
                  ) : (
                    <span>{l.words}</span>
                  )}
                  {reason && <span className="text-caption text-attention">{reason}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

/**
 * What Save just saved, as its confirmation: how many, what changed (the server's own account of this Save), every
 * answer by group, and Undo, which puts them all back, not saved yet. What couldn't be saved says why and stays
 * in To review. Then on: the next card still to do, or Home.
 */
export function Saved({
  lines,
  changes,
  refused,
  left,
  onUndo,
  onNext,
}: {
  lines: SavedLine[];
  changes: WhatChanges;
  refused: { rowId: string; error: string }[];
  /** Cards still to do or answered and kept back: Keep reviewing goes to them. */
  left: number;
  onUndo: (() => void) | undefined;
  onNext: () => void;
}) {
  const tab = useTabView();
  const nameOf = (id: string) => tab.state.ledger.people.find((p) => p.id === id)?.name.split(" ")[0] ?? "Someone";
  const groups = SUMMARY_GROUPS.map((g) => ({ group: g, lines: lines.filter((l) => l.group === g) })).filter((g) => g.lines.length > 0);
  const someoneOwes = tab.owedToYou.total > 0;
  return (
    <div data-testid="review-saved" className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-positive text-white">
          <Check className="size-6" strokeWidth={2.5} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h1 role="status" className="text-heading font-semibold tracking-tight">
            {formatCount(lines.length)} saved
          </h1>
          <p className="text-muted-foreground">They count now, and each one is in its payment&apos;s history.</p>
        </div>
      </div>
      {refused.length > 0 && (
        <p role="alert" data-testid="review-notice" className="text-caption font-medium text-attention">
          {formatCount(refused.length)} couldn&apos;t be saved and {refused.length === 1 ? "waits" : "wait"} in To review: {refused[0]?.error ?? ""}
        </p>
      )}
      <section aria-label="What changed" className="flex flex-col gap-3 rounded-[18px] border bg-card p-4 md:p-5">
        <h2 className="text-caption font-semibold text-muted-foreground uppercase">What changed</h2>
        <Changes changes={changes} nameOf={nameOf} />
      </section>
      <div data-testid="confirmed-lines" className="flex flex-col gap-6">
        <SummaryLines groups={groups} why={() => null} />
      </div>
      <div className="flex flex-wrap gap-2.5">
        {left > 0 ? (
          <Button data-testid="keep-reviewing" onClick={onNext}>
            Keep reviewing · {formatCount(left)} left
          </Button>
        ) : (
          <Button asChild>
            <Link href="/">Back to Home</Link>
          </Button>
        )}
        {onUndo && (
          <Button data-testid="undo-save" variant="secondary" onClick={onUndo}>
            Undo
          </Button>
        )}
        {left === 0 && someoneOwes && (
          <Button asChild variant="secondary">
            <Link href="/people">Remind people</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Nothing left to review. */
export function AllCaughtUp({ note = null }: { note?: string | null }) {
  const tab = useTabView();
  const someoneOwes = tab.owedToYou.total > 0;
  return (
    <div data-testid="all-caught-up" className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
      <span aria-hidden className="flex size-18 items-center justify-center rounded-[22px] bg-positive text-white">
        <Check className="size-8" strokeWidth={2.5} />
      </span>
      <h1 className="hero text-[2.5rem] leading-tight">All caught up</h1>
      {note && (
        <p role="alert" data-testid="review-notice" className="max-w-80 text-caption font-medium text-attention">
          {note}
        </p>
      )}
      <p className="max-w-80 text-muted-foreground">Nothing waits for you. New payments land here as your banks send them.</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <Button asChild>
          <Link href="/">Back to Home</Link>
        </Button>
        {someoneOwes && (
          <Button asChild variant="secondary">
            <Link href="/people">Remind people</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
