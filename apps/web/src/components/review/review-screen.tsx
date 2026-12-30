"use client";

import { Check, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { PendingPickCard } from "@/components/activity/pending-pick-card";
import { ReviewIntro } from "@/components/activity/review-intro";
import { TieCard } from "@/components/activity/tie-card";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { cardsLeft, finish, progress, reopen, reviewOrder, skip, splitSuggestions, tally, withServer, type DoneCard } from "@/lib/tab/review";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { categoryName, rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

import { isTyping, Kbd, plainKey } from "./parts";
import { PaybackCard } from "./payback-card";
import { useReviewRun, writeRun } from "./run";
import { SpendCard } from "./spend-card";

/** How many of the cards still to go the laptop's queue lists before "N more". */
const QUEUE_SHOWN = 6;

/**
 * To review, one card at a time. The queue is To review oldest first, with
 * skipped cards at the end; Close and Skip keep your place, and coming back
 * starts at the first card left. Each button saves one change through the
 * one write path, then the next card shows; the bar that names the change
 * offers Undo for 5 seconds (and ⌘Z), which undoes that history entry. On a
 * laptop the queue sits on the left and every button has its key.
 */
export function ReviewScreen() {
  const tab = useTabView();
  const store = useTabStore();
  const router = useRouter();
  const [stored, update] = useReviewRun();
  // The card you jumped to (laptop queue, Undo), or the one you're on after saving its category (done, and still there to say who it was for).
  // "Review it" on a row's own screen opens its card first (?row=).
  const asked = useSearchParams().get("row");
  const [focus, setFocus] = useState<string | null>(() => (asked && tab.toReview.includes(asked) ? asked : null));
  const [notice, setNotice] = useState<{ words: string; entryId: string | null; rowId: string; error?: boolean } | null>(null);

  const order = useMemo(() => reviewOrder(tab), [tab]);
  // A save that couldn't be read back leaves the screen behind the server: no card is worked out from it, and
  // the run isn't measured against it either (the app's StaleNotice offers Reload).
  const stale = useSyncExternalStore(store.subscribe, store.getStale, store.getStale);
  // The server wins: a card whose change was undone elsewhere is back in To review, so it's back in the line...
  const run = stale ? stored : withServer(stored, order);
  // ...and the run is kept that way, so a card undone elsewhere never comes back later with its old words and entry.
  useEffect(() => {
    if (!stale && run !== stored) update((r) => withServer(r, order));
  }, [stale, run, stored, order, update]);
  const pinned = focus && rowById(tab, focus) ? focus : null;
  // One rule for the card on screen: once its row is out of To review (its category saved, or a later change undone
  // over one that checked it), the server says it's reviewed, so the run counts it done; Skip and jumps move on with it counted.
  useEffect(() => {
    if (stale || !pinned || order.includes(pinned) || stored.done.some((d) => d.rowId === pinned)) return;
    const name = rowById(tab, pinned)?.row.name ?? "A payment";
    update((r) => finish(r, { rowId: pinned, entryId: null, kind: "other", words: `${name}: reviewed`, at: Date.now() }));
  }, [stale, pinned, order, stored, tab, update]);
  // Suggestions for every card in the line, and for the one on screen even once it's left To review (its category saved).
  const suggestions = useMemo(() => splitSuggestions(tab, pinned ? [pinned] : []), [tab, pinned]);
  const waiting = cardsLeft(order, run);
  // A pinned card can already be done (its category saved): it's counted there, not in the line.
  const pinnedDone = pinned ? run.done.findIndex((d) => d.rowId === pinned) : -1;
  const left = pinned && pinnedDone < 0 && !waiting.includes(pinned) ? [pinned, ...waiting] : waiting;
  const current = pinned ?? left[0] ?? null;
  const view = current ? rowById(tab, current) : undefined;
  const { at, of } = pinnedDone >= 0 ? { at: pinnedDone + 1, of: run.done.length + left.length } : progress(run, left, current);

  // The notice (and its Undo) stays 5 seconds.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice((n) => (n === notice ? null : n)), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /**
   * One save (or undo) at a time, and the next card only once it's saved and read back: each card is
   * worked out from the ledger as saved (who owes what, who to suggest), so a card shown before the last
   * save landed could offer a share that save just paid. Presses meanwhile are ignored; the button says Saving….
   */
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  /** Runs `send` alone; then, with the next press already free (never a new card showing Saving…), `then` with its result. */
  const exclusive = async <T,>(send: () => Promise<T>, then: (result: T) => void) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    let result: T;
    try {
      result = await send();
    } finally {
      working.current = false;
      setBusy(false);
    }
    then(result);
  };

  /** Saves one change for the card on screen, then the next card; a refusal keeps this one, with why. */
  const save = (rowId: string, change: Change, card: Omit<DoneCard, "entryId" | "rowId" | "at">) => {
    if (working.current) return;
    setNotice(null);
    // Pinned while it saves: the save leaves To review (and the store reads it back) before the next card shows.
    setFocus(rowId);
    return exclusive(
      () => store.change(change),
      (result) => {
        if (!result.ok) return setNotice({ words: result.error, entryId: null, rowId, error: true });
        const entryId = result.entry?.id ?? null;
        update((r) => finish(r, { ...card, rowId, entryId, at: Date.now() }));
        setFocus(null);
        setNotice({ words: card.words, entryId, rowId });
      },
    );
  };

  /** A tie or a pending pick saved on its own card. */
  const doneElsewhere = (rowId: string) => (words: string, entryId: string | null) => {
    update((r) => finish(r, { rowId, entryId, kind: "other", words, at: Date.now() }));
    setFocus(null);
    setNotice({ words, entryId, rowId });
  };

  const undo = (card: { rowId: string; entryId: string | null }) => {
    const entryId = card.entryId;
    if (!entryId) return;
    setNotice(null);
    return exclusive(
      () => store.undo(entryId),
      (result) => {
        if (!result.ok) return setNotice({ words: result.error, entryId: null, rowId: card.rowId, error: true });
        update((r) => reopen(r, card.rowId));
        setFocus(card.rowId);
        setNotice({ words: "Undone.", entryId: null, rowId: card.rowId });
      },
    );
  };
  const lastDone = [...run.done].reverse().find((d) => d.entryId);

  const close = () => router.push("/");
  const skipCard = () => {
    if (!current || working.current) return;
    update((r) => skip(r, current));
    setFocus(null);
  };

  // → skip, Esc close, ⌘Z undo the last card (the cards handle their own keys).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !event.shiftKey) {
        // In a text field, ⌘Z is the field's own undo.
        if (!lastDone || isTyping(event.target) || document.querySelector("[role=dialog]")) return;
        event.preventDefault();
        void undo(lastDone);
        return;
      }
      if (!plainKey(event)) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        skipCard();
      } else if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // What just happened, with Undo for 5 seconds (no "are you sure?" dialogs); on the held screen too, so the save just made can be undone.
  const bar = (
  <div
    role="status"
    data-testid="undo-bar"
    className={cn(
      "fixed inset-x-4 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-primary py-2 pr-2 pl-4 text-caption text-primary-foreground shadow-lg md:bottom-6",
      "data-[shown]:animate-in data-[shown]:fade-in-0 data-[shown]:slide-in-from-bottom-2",
      !notice && "sr-only",
    )}
    data-shown={notice ? "" : undefined}
  >
    <span className="min-w-0 py-1.5">{notice?.words}</span>
    {notice?.entryId && (
      <button
        type="button"
        className="tap press h-9 shrink-0 rounded-full px-3 font-semibold text-primary-foreground underline-offset-4 hover:underline"
        onClick={() => void undo(notice)}
      >
        Undo
      </button>
    )}
  </div>
  );

  if (stale) {
    return (
      // The app's notice says "Saved. Reload to see it." with Reload; this only says why no card shows.
      <div data-testid="review-stale" className="flex flex-col items-center gap-4 py-20 text-center">
        <p className="hero text-[2rem] leading-tight">Saved</p>
        <p className="max-w-80 text-muted-foreground">Tab couldn&apos;t read your payments back just now, so the next card waits for a reload.</p>
        {bar}
      </div>
    );
  }

  if (!current || !view) {
    return <AllCaughtUp run={run} onHome={() => writeRun(null)} />;
  }

  const back = `/review`;
  const cardFor = () => {
    if (view.tie) return <TieCard key={view.row.id} rowId={view.row.id} onDone={doneElsewhere(view.row.id)} />;
    if (view.pendingPick) return <PendingPickCard key={view.row.id} rowId={view.row.id} onDone={doneElsewhere(view.row.id)} />;
    const onSave = (change: Change, card: Omit<DoneCard, "entryId" | "rowId" | "at">) => void save(view.row.id, change, card);
    // The category saves on its own (one history entry) and the card stays, to finish who it was for.
    const onCategory = (categoryId: string | null) => {
      setFocus(view.row.id);
      void exclusive(
        () => store.change({ kind: "setCategory", rowId: view.row.id, categoryId }),
        (result) => {
          if (!result.ok) return setNotice({ words: result.error, entryId: null, rowId: view.row.id, error: true });
          // Saving a category checks the row (it leaves To review), so the card counts as done, and stays on screen
          // to say who it was for (a later button there replaces this as the card's change; Skip moves on with it done).
          const words = `${view.row.name}: ${categoryName(store.getView().state, categoryId)}`;
          const entryId = result.entry?.id ?? null;
          update((r) => finish(r, { rowId: view.row.id, entryId, kind: "other", words, at: Date.now() }));
          setNotice({ words, entryId, rowId: view.row.id });
        },
      );
    };
    if (view.row.amount > 0) {
      return <PaybackCard key={view.row.id} view={view} busy={busy} onSave={onSave} linkHref={`/activity/${encodeURIComponent(view.row.id)}/link?back=${encodeURIComponent(back)}`} />;
    }
    return (
      <SpendCard
        key={view.row.id}
        view={view}
        suggestion={suggestions[view.row.id]}
        busy={busy}
        onSave={onSave}
        onCategory={onCategory}
      />
    );
  };

  return (
    <div className="grid gap-x-10 md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
      <Queue run={run} left={left} current={current} onJump={setFocus} busy={busy} at={at} of={of} />
      <div className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-4 pb-24 md:pb-0">
        <header className="flex flex-col gap-3">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center">
            <button type="button" onClick={close} className="tap -ml-2 inline-flex h-10 w-fit items-center gap-1 rounded-md px-2 text-muted-foreground hover:text-foreground">
              <X className="size-4" aria-hidden />
              Close
              <Kbd>Esc</Kbd>
            </button>
            <h1 data-testid="review-progress" className="text-caption text-muted-foreground tabular-nums">
              <span className="sr-only">To review: </span>
              {at} of {of}
            </h1>
            <button
              type="button"
              onClick={skipCard}
              className="tap -mr-2 inline-flex h-10 w-fit items-center gap-1 justify-self-end rounded-md px-2 text-muted-foreground hover:text-foreground"
            >
              Skip
              <ChevronRight className="size-4" aria-hidden />
              <Kbd>→</Kbd>
            </button>
          </div>
          <div
            role="progressbar"
            aria-label="Reviewed"
            aria-valuemin={0}
            aria-valuemax={of}
            aria-valuenow={run.done.length}
            className="h-1 overflow-hidden rounded-full bg-secondary"
          >
            <div className="h-full origin-left rounded-full bg-positive transition-transform duration-200 ease-out" style={{ transform: `scaleX(${of ? run.done.length / of : 0})` }} />
          </div>
        </header>

        {at === 1 && run.done.length === 0 && <ReviewIntro startDate={tab.state.startDate} />}

        <div data-testid="card-slot" data-row-id={view.row.id} className="contents">
          {cardFor()}
        </div>

        <p className="hidden text-center text-caption text-muted-foreground md:block">
          Keys: 1–9 pick people · ↵ save · M just me · N not mine · T transfer · → skip · ⌘Z undo · Esc close
        </p>
        <p className="text-center text-caption">
          <Link href={`/activity/${encodeURIComponent(view.row.id)}?back=${encodeURIComponent(back)}`} className="hit text-link">
            More options for this payment
          </Link>
        </p>
      </div>

      {bar}
    </div>
  );
}

/** The laptop's queue: done this run (✓), the card you're on, and what's next; click any card still to go to jump to it. */
function Queue({
  run,
  left,
  current,
  onJump,
  busy,
  at,
  of,
}: {
  run: ReturnType<typeof useReviewRun>[0];
  left: string[];
  current: string;
  onJump: (id: string) => void;
  busy: boolean;
  at: number;
  of: number;
}) {
  const tab = useTabView();
  const shown = left.slice(0, QUEUE_SHOWN);
  const more = left.length - shown.length;
  const line = (id: string) => rowById(tab, id);
  return (
    <aside aria-label="Queue" className="sticky top-8 hidden h-fit flex-col gap-2 md:flex">
      <div className="flex items-baseline justify-between px-3">
        <h2 className="text-title font-semibold">To review</h2>
        <span className="text-caption text-muted-foreground tabular-nums">
          {at} of {of}
        </span>
      </div>
      <ol className="flex flex-col">
        {run.done.map((d) => {
          const v = line(d.rowId);
          if (!v) return null;
          return (
            <li key={d.rowId}>
              <Link
                href={`/activity/${encodeURIComponent(d.rowId)}`}
                className="flex h-11 items-center gap-2 rounded-xl px-3 text-muted-foreground hover:bg-accent"
                title={d.words}
              >
                <Check className="size-3.5 shrink-0" aria-label="Done" />
                <span className="min-w-0 flex-1 truncate">{v.row.name}</span>
                <Money cents={v.row.amount} signed className="shrink-0" />
              </Link>
            </li>
          );
        })}
        {shown.map((id) => {
          const v = line(id);
          if (!v) return null;
          const on = id === current;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => !busy && onJump(id)}
                aria-current={on ? "step" : undefined}
                className={cn("flex h-11 w-full items-center gap-2 rounded-xl px-3 text-left hover:bg-accent", on && "bg-primary-soft font-semibold hover:bg-primary-soft")}
              >
                <span className="min-w-0 flex-1 truncate">{v.row.name}</span>
                <Money cents={v.row.amount} signed colorIn className="shrink-0" />
              </button>
            </li>
          );
        })}
        {more > 0 && <li className="px-3 py-2 text-caption text-muted-foreground">{more} more…</li>}
      </ol>
    </aside>
  );
}

/** The end of the queue: what this run did, and where to go next. */
function AllCaughtUp({ run, onHome }: { run: ReturnType<typeof useReviewRun>[0]; onHome: () => void }) {
  const t = tally(run);
  const summary =
    t.reviewed === 0
      ? "Nothing waits for you. New payments land here as your banks send them."
      : `${t.reviewed} reviewed in ${t.minutes === 1 ? "1 minute" : `${t.minutes} minutes`}. ${t.splits === 1 ? "1 split" : `${t.splits} splits`} saved, ${t.paybacks === 1 ? "1 payback" : `${t.paybacks} paybacks`} linked.`;
  return (
    <div data-testid="all-caught-up" className="flex flex-col items-center gap-4 py-20 text-center">
      <span aria-hidden className="flex size-18 items-center justify-center rounded-[22px] bg-positive text-white">
        <Check className="size-8" strokeWidth={2.5} />
      </span>
      <h1 className="hero text-[2.5rem] leading-tight">All caught up</h1>
      <p className="max-w-80 text-muted-foreground">{summary}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <Button asChild>
          <Link href="/" onClick={onHome}>
            Back to Home
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/people" onClick={onHome}>
            Remind people
          </Link>
        </Button>
      </div>
    </div>
  );
}
