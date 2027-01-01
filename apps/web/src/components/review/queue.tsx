"use client";

import { AlertTriangle, Circle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Money } from "@/components/money";
import { Sheet } from "@/components/sheet";
import { useThisYear } from "@/lib/tab/today";
import { draftLine, type QueueCard } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { formatDay } from "@/lib/dates";
import { rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/counts";
import { formatCents } from "@/lib/money";

/** How long a confirmed card takes to leave the list (DESIGN.md: small exits, 150–250 ms). */
const LEAVE_MS = 200;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The cards as the list shows them: what's left, plus a card that just left (confirmed) for the moment it takes
 * to fold away. With reduced motion it goes at once.
 */
function useLeaving(queue: readonly QueueCard[]): { card: QueueCard; leaving: boolean }[] {
  const [gone, setGone] = useState<{ card: QueueCard; index: number }[]>([]);
  const last = useRef(queue);
  // Each departing card's own timer: a later change to the list never cancels one (only leaving the screen does).
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const now = new Set(queue.map((c) => c.rowId));
    const left = last.current.flatMap((card, index) => (now.has(card.rowId) ? [] : [{ card, index }]));
    last.current = queue;
    if (left.length === 0 || reducedMotion()) return;
    setGone((g) => [...g.filter((x) => !now.has(x.card.rowId)), ...left]);
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setGone((g) => g.filter((x) => !left.some((l) => l.card.rowId === x.card.rowId)));
    }, LEAVE_MS);
    timers.current.add(timer);
  }, [queue]);
  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const t of all) window.clearTimeout(t);
    };
  }, []);
  const shown: { card: QueueCard; leaving: boolean }[] = queue.map((card) => ({ card, leaving: false }));
  for (const g of [...gone].sort((a, b) => a.index - b.index)) {
    if (!shown.some((s) => s.card.rowId === g.card.rowId)) shown.splice(Math.min(g.index, shown.length), 0, { card: g.card, leaving: true });
  }
  return shown;
}

/** One card's mark: ○ to do, ● answered, not saved yet, ⚠ look again (a skipped card says so in words under its name). */
function Mark({ state }: { state: QueueCard["state"] }) {
  if (state === "look") return <AlertTriangle className="size-3.5 shrink-0 text-attention" aria-label="Look again" />;
  if (state === "drafted") return <span role="img" aria-label="Not saved yet" className="mx-[3px] size-2 shrink-0 rounded-full bg-primary" />;
  return <Circle className="size-3.5 shrink-0 text-muted-foreground" aria-label="To do" />;
}

/**
 * The queue as a list: every card left (to do, drafted, look again), in order, each one a button that opens it.
 * A drafted card says what it will do. A confirmed card folds out of the list.
 */
export function QueueList({ queue, current, onOpen }: { queue: readonly QueueCard[]; current: string | null; onOpen: (rowId: string) => void }) {
  const tab = useTabView();
  const thisYear = useThisYear();
  const shown = useLeaving(queue);
  return (
    <ol aria-label="Cards left" className="flex flex-col">
      {shown.map(({ card, leaving }) => {
        const v = rowById(tab, card.rowId);
        if (!v) return null;
        const on = card.rowId === current;
        // What it will do, without its own name again.
        const words = card.draft ? (draftLine(tab, card.rowId, card.draft.draft, thisYear)?.what ?? null) : null;
        // Money in that's partly linked, back for what's left: what's still not counted, on the card's line.
        const left = v.row.amount > 0 && v.left !== null && v.left > 0 && v.left < v.row.amount ? v.left : 0;
        return (
          <li
            key={card.rowId}
            data-testid="queue-card"
            data-row-id={card.rowId}
            data-state={card.state}
            data-leaving={leaving || undefined}
            aria-hidden={leaving || undefined}
            className={cn("grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none", leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]")}
          >
            <div className="min-h-0 overflow-hidden">
              <button
                type="button"
                tabIndex={leaving ? -1 : undefined}
                onClick={() => onOpen(card.rowId)}
                aria-current={on ? "step" : undefined}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-transparent px-3 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring",
                  on && "border-foreground/70 bg-card font-semibold hover:bg-card",
                )}
              >
                <Mark state={card.state} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{v.row.name}</span>
                  {card.state === "look" ? (
                    <span className="truncate text-caption font-normal text-attention">Changed since you answered</span>
                  ) : (
                    // Its day first, as on the card; then what it will do, or that you skipped it.
                    <span className="truncate text-caption font-normal text-muted-foreground">
                      {[formatDay(v.date, thisYear, { weekday: true }), words ?? (card.skipped ? "Skipped" : left ? `${formatCents(left)} left, not counted yet` : null)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </span>
                <Money cents={v.row.amount} signed colorIn className="shrink-0 font-normal" />
              </button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The counts above a list: how many to do, answered but not saved yet, and to look at again. */
export function countWords(c: { toDo: number; drafted: number; look: number }): string {
  return [`${formatCount(c.toDo)} to do`, ...(c.drafted ? [`${formatCount(c.drafted)} not saved yet`] : []), ...(c.look ? [`${formatCount(c.look)} to look at again`] : [])].join(" · ");
}

/** The laptop's queue: its own column that scrolls on its own. */
export function QueueColumn({
  queue,
  current,
  counts,
  onOpen,
}: {
  queue: readonly QueueCard[];
  current: string | null;
  counts: { toDo: number; drafted: number; look: number };
  onOpen: (rowId: string) => void;
}) {
  return (
    <aside aria-label="Queue" className="sticky top-8 hidden max-h-[calc(100dvh-4rem)] flex-col gap-2 md:flex">
      <div className="flex flex-col gap-0.5 px-3">
        <h2 className="text-title font-semibold">To review</h2>
        <p data-testid="queue-counts" className="text-caption text-muted-foreground tabular-nums">
          {countWords(counts)}
        </p>
      </div>
      <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 pb-2">
        <QueueList queue={queue} current={current} onOpen={onOpen} />
      </div>
    </aside>
  );
}

/** The phone's queue: the same list, as a sheet from the counter. */
export function QueueSheet({
  open,
  onOpenChange,
  queue,
  current,
  counts,
  onOpen,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  queue: readonly QueueCard[];
  current: string | null;
  counts: { toDo: number; drafted: number; look: number };
  onOpen: (rowId: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="To review" description={countWords(counts)}>
      <QueueList
        queue={queue}
        current={current}
        onOpen={(id) => {
          onOpenChange(false);
          onOpen(id);
        }}
      />
    </Sheet>
  );
}
