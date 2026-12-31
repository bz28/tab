"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatMonth } from "@/lib/dates";
import type { Draft, WhatChanges } from "@/lib/labels/drafts";
import { useThisYear } from "@/lib/tab/today";
import { draftLine, needs, SUMMARY_GROUPS, type QueueCard, type SummaryGroup } from "@/lib/tab/review";
import { useTabStore, useTabView, type ConfirmRun } from "@/lib/tab/store";
import { rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** A line Save wrote: what it said, and the answer itself (for Save's Undo, which puts it back as it was). */
export interface SavedLine {
  rowId: string;
  group: SummaryGroup;
  words: string;
  draft: Draft;
}

/** A line of the summary: one card's answer, what it will do, and whether it goes in this Save. */
interface Line {
  rowId: string;
  group: SummaryGroup;
  words: string;
  /** Why it won't go in (it changed underneath, it needs a split you left out, or the server said why). */
  blocked: string | null;
}

/** "Your spend in December 2026 $545.15 → $480.15 · Owed to you … · Alex …": only what moves. */
function Changes({ changes, nameOf }: { changes: WhatChanges | null; nameOf: (id: string) => string }) {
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
 * The end of a run, and the one place money changes: every answer not saved yet, grouped by what it does, each
 * with its payment's amount and day, and ticked to go in (a card that changed underneath isn't, and says why). Tap
 * a line's name to reopen its card. At the top, what saving changes, worked out on the server exactly as Save will.
 * Save N writes them all through the write path in one batch; the ones you untick stay not saved yet. On a phone
 * Save stays at the bottom of the screen, however long the list.
 */
export function Summary({
  queue,
  onOpen,
  onConfirmed,
  onFailed,
}: {
  queue: readonly QueueCard[];
  onOpen: (rowId: string) => void;
  /** Confirm didn't go through, or its answer was lost: why, for the screen to say (the summary may be gone by then). */
  onFailed: (words: string) => void;
  onConfirmed: (run: ConfirmRun, lines: SavedLine[]) => void;
}) {
  const tab = useTabView();
  const thisYear = useThisYear();
  const store = useTabStore();
  const drafted = queue.filter((c) => c.draft);
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const [preview, setPreview] = useState<{ ids: string; run: ConfirmRun } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const nameOf = (id: string) => tab.state.ledger.people.find((p) => p.id === id)?.name.split(" ")[0] ?? "Someone";
  const base = drafted.flatMap((c): (Line & { draft: NonNullable<QueueCard["draft"]> })[] => {
    const line = c.draft ? draftLine(tab, c.rowId, c.draft.draft, thisYear) : null;
    return line && c.draft ? [{ rowId: c.rowId, group: line.group, words: line.words, draft: c.draft, blocked: c.draft.status === "look" ? (c.draft.why ?? "Changed since you answered") : null }] : [];
  });
  // A payback that links a share only a drafted split makes goes in only with that split.
  const lines: Line[] = base.map((l) => {
    if (l.blocked) return l;
    const missing = needs(tab, l.draft.draft).find((id) => off.has(id) || base.find((b) => b.rowId === id)?.blocked);
    return missing ? { ...l, blocked: `Needs the ${rowById(tab, missing)?.row.name ?? "split"} split above` } : l;
  });
  const kept = lines.filter((l) => !l.blocked && !off.has(l.rowId)).map((l) => l.rowId);
  const ids = kept.join(",");
  const refused = new Map((preview?.ids === ids ? preview.run.refused : []).map((r) => [r.rowId, r.error]));
  const going = kept.filter((id) => !refused.has(id));

  // What saving would change, from the server (the same plan and checks as Save), each time the ticks change: at
  // once the first time, then a moment after the last tick, keeping the last answer on screen meanwhile.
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

  const confirm = async () => {
    if (going.length === 0) return setError("Tick at least one to save.");
    setBusy(true);
    setError("");
    const run = await store.confirm(going);
    setBusy(false);
    // Said once, by the screen, so it shows whether or not drafts (and this summary) are left.
    if ("failed" in run) return onFailed(run.failed);
    onConfirmed(
      run,
      base.filter((l) => run.confirmed.includes(l.rowId)).map((l) => ({ rowId: l.rowId, group: l.group, words: l.words, draft: l.draft.draft })),
    );
  };

  const groups = useMemo(() => SUMMARY_GROUPS.map((g) => ({ group: g, lines: lines.filter((l) => l.group === g) })).filter((g) => g.lines.length > 0), [lines]);
  const toDo = queue.filter((c) => !c.draft).length;

  return (
    <div data-testid="review-summary" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading font-semibold tracking-tight">Ready to save</h1>
        <p className="text-muted-foreground">
          Nothing below counts until you save. Untick anything you&apos;re not sure of: it waits here, not saved yet{toDo > 0 ? `, and ${toDo} still ${toDo === 1 ? "waits" : "wait"} to do` : ""}.
        </p>
      </div>

      <section aria-label="What changes" className="flex flex-col gap-3 rounded-[18px] border bg-card p-4 md:p-5">
        <h2 className="text-caption font-semibold text-muted-foreground uppercase">What changes</h2>
        <Changes changes={preview?.run.changes ?? null} nameOf={nameOf} />
      </section>

      {groups.map(({ group, lines: ls }) => (
        <section key={group} aria-label={group} className="flex flex-col gap-1">
          <h2 className={cn("px-1 text-caption font-semibold", group === "Still no category" ? "text-attention" : "text-muted-foreground")}>
            {group} · {ls.length}
          </h2>
          {group === "Still no category" && <p className="px-1 text-caption text-muted-foreground">Tap one to pick its category, or save it as it is.</p>}
          <ul className="flex flex-col divide-y rounded-[18px] border bg-card">
            {ls.map((l) => {
              const why = l.blocked ?? refused.get(l.rowId) ?? null;
              const on = !l.blocked && !off.has(l.rowId);
              return (
                <li key={l.rowId} data-testid="summary-line" data-row-id={l.rowId} className="flex items-start gap-3 px-3 py-2.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on && !refused.has(l.rowId)}
                    aria-label={`Save ${l.words}`}
                    aria-disabled={!!l.blocked || undefined}
                    onClick={() => {
                      if (l.blocked) return onOpen(l.rowId);
                      setOff((o) => {
                        const next = new Set(o);
                        if (next.has(l.rowId)) next.delete(l.rowId);
                        else next.add(l.rowId);
                        return next;
                      });
                    }}
                    className="tap -m-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                  >
                    <span aria-hidden className={cn("flex size-6 items-center justify-center rounded-md border", on && !refused.has(l.rowId) ? "border-positive bg-positive text-white" : "bg-card")}>
                      {on && !refused.has(l.rowId) && <Check className="size-4" strokeWidth={3} />}
                    </span>
                  </button>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <button type="button" onClick={() => onOpen(l.rowId)} className="hit w-fit text-left underline-offset-4 hover:underline">
                      {l.words}
                    </button>
                    {why && <span className="text-caption text-attention">{why}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {error && (
        <p role="alert" className="text-caption font-medium text-destructive">
          {error}
        </p>
      )}
      {/* On a phone Save stays in reach at the bottom of the screen, however long the list; on a laptop it ends the list. */}
      <div className="sticky bottom-0 -mx-4 flex flex-col gap-2 border-t bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <Button data-testid="confirm" size="lg" className="h-13 rounded-full text-title" aria-busy={busy || undefined} onClick={() => void confirm()}>
          {busy ? "Saving…" : `Save ${going.length}`}
        </Button>
      </div>
    </div>
  );
}

/** Nothing left: what was just saved, and where to go next. */
export function AllCaughtUp({ confirmed, note = null }: { confirmed: SavedLine[] | null; note?: string | null }) {
  const tab = useTabView();
  const groups = SUMMARY_GROUPS.map((g) => ({ group: g, lines: (confirmed ?? []).filter((l) => l.group === g) })).filter((g) => g.lines.length > 0);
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
      <p className="max-w-80 text-muted-foreground">
        {confirmed?.length
          ? `${confirmed.length} saved. They count now, and each one is in its payment's history.`
          : "Nothing waits for you. New payments land here as your banks send them."}
      </p>
      {groups.length > 0 && (
        <ul data-testid="confirmed-lines" className="flex w-full flex-col gap-3 text-left">
          {groups.map(({ group, lines }) => (
            <li key={group} className="flex flex-col gap-1">
              <span className="text-caption font-semibold text-muted-foreground">{group}</span>
              <ul className="flex flex-col gap-0.5 text-caption">
                {lines.map((l) => (
                  <li key={l.rowId}>{l.words}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <Button asChild>
          <Link href="/">
            Back to Home
          </Link>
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
