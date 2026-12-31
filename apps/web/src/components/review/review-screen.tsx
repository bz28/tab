"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { PendingPickCard } from "@/components/activity/pending-pick-card";
import { RowNotice } from "@/components/activity/row-sections";
import { ReviewIntro } from "@/components/activity/review-intro";
import { TieCard } from "@/components/activity/tie-card";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { draftedState, type Draft } from "@/lib/labels/drafts";
import { yearIn } from "@/lib/dates";
import { draftLine, firstCard, nextCard, previousCard, queueCounts, reviewQueue, splitSuggestions } from "@/lib/tab/review";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { rowById } from "@/lib/tab/views";
import { useKeys } from "@/lib/use-now";
import { cn } from "@/lib/utils";

import { CategoryRow, DraftNote, Kbd, plainKey } from "./parts";
import { PaybackCard } from "./payback-card";
import { countWords, QueueColumn, QueueSheet } from "./queue";
import { SpendCard } from "./spend-card";
import { AllCaughtUp, Summary, type SavedLine } from "./summary";

/** Placeholder ids for people a draft would add, in order, the same each time: never sent (cards answer them by name). */
const placeholderIds = () => {
  let n = 0;
  return () => `planned-${n++}`;
};

/** Where you are: a card, or the summary. */
type Place = { card: string } | "summary";

/**
 * To review, one card at a time, as drafts. Answering a card drafts it and
 * shows the next card still to do; nothing counts until you confirm. Next,
 * Back, Skip and jumping (the list on a laptop, the counter's sheet on a
 * phone) move freely, and leaving a card you changed keeps what you did as
 * its draft. Once nothing waits, the summary lists every draft and Confirm
 * writes the ones you keep through the one write path in one batch. Drafts
 * live on the server, so Close, reload or another device carry on where you
 * were.
 */
export function ReviewScreen() {
  const tab = useTabView();
  const store = useTabStore();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get("row");
  // The app-wide bar's Save opens the summary itself.
  const askedSummary = params.get("summary") === "1";
  const queue = useMemo(() => reviewQueue(tab), [tab]);
  const counts = queueCounts(queue);
  const stale = useSyncExternalStore(store.subscribe, store.getStale, store.getStale);
  // Drafts on their way to the server: the screen says it's busy until they land.
  const sending = useSyncExternalStore(store.subscribe, store.getPending, store.getPending) > 0;

  const [place, setPlace] = useState<Place | null>(() => {
    if (asked && queue.some((c) => c.rowId === asked)) return { card: asked };
    if (askedSummary && queue.some((c) => c.draft)) return "summary";
    const first = firstCard(queue);
    return first ? { card: first } : queue.length ? "summary" : null;
  });
  const [confirmed, setConfirmed] = useState<SavedLine[] | null>(null);
  const [notice, setNotice] = useState<{ words: string; ok: boolean } | null>(null);
  // What the last Save wrote, for its Undo (5 seconds): undone together, and back to not saved yet.
  const [justSaved, setJustSaved] = useState<{ words: string; entries: string[]; drafts: { rowId: string; draft: Draft }[]; error?: boolean } | null>(null);
  useEffect(() => {
    if (!justSaved || justSaved.error) return;
    const timer = window.setTimeout(() => setJustSaved(null), 5000);
    return () => window.clearTimeout(timer);
  }, [justSaved]);
  const undoSave = async () => {
    if (!justSaved) return;
    const { entries, drafts } = justSaved;
    setJustSaved(null);
    const result = await store.undoSave(entries, drafts);
    if (!result.ok) return setJustSaved({ words: result.error, entries: [], drafts: [], error: true });
    setConfirmed(null);
    setNotice(null);
    // Exactly as before Save: the summary, with every answer back.
    setPlace("summary");
    setJustSaved({ words: `Undone: ${result.restored} not saved yet`, entries: [], drafts: [] });
  };
  const savedNotice = (
    <RowNotice
      notice={justSaved ? { text: justSaved.words, ...(justSaved.entries.length ? { undo: "save" } : {}), ...(justSaved.error ? { error: true } : {}) } : null}
      onUndo={() => void undoSave()}
    />
  );
  const [sheet, setSheet] = useState(false);
  // A card cleared back to To do opens fresh.
  const [fresh, setFresh] = useState(0);

  // The card on screen; one that left the queue (confirmed elsewhere) falls to the first still waiting, or the summary.
  const onCard = place !== "summary" && place && queue.some((c) => c.rowId === place.card) ? place.card : null;
  const fallback = firstCard(queue);
  const current = place === "summary" && counts.drafted + counts.look > 0 ? null : (onCard ?? fallback);
  // The summary is for drafts: with none (all confirmed), the cards still to do show.
  const showSummary = (place === "summary" && counts.drafted + counts.look > 0) || (!current && queue.length > 0);
  const card = current ? queue.find((c) => c.rowId === current) : undefined;
  const view = current ? rowById(tab, current) : undefined;
  const draft = card?.draft ?? null;
  const index = current ? queue.findIndex((c) => c.rowId === current) : -1;

  // The category, in the card's draft with its answer: what the draft says, or the bank's guess until you pick one.
  const [category, setCategory] = useState<{ rowId: string; id: string | null } | null>(null);
  const categoryTouched = !!current && (category?.rowId === current || draft?.draft.categoryId !== undefined);
  const categoryValue =
    category?.rowId === current ? category.id : draft?.draft.categoryId !== undefined ? draft.draft.categoryId : (view?.labels.categoryId ?? null);
  // What the card would answer now, while you change things on it without pressing a button.
  const working = useRef<{ rowId: string; answer: Change | null } | null>(null);

  const suggestions = useMemo(() => splitSuggestions(tab, current ? [current] : []), [tab, current]);
  // A money-in card reads your state with the other cards' drafts on top: the shares a drafted split makes.
  const planned = useMemo(
    () =>
      view && view.row.amount > 0
        ? draftedState(
            tab.state,
            tab.drafts.filter((d) => d.status !== "dropped"),
            // Someone new a draft adds gets a placeholder id here (the same on every pass): only the server makes real ones.
            { who: "user", newId: placeholderIds() },
            view.row.id,
          )
        : tab.state,
    [tab, view],
  );

  const draftOf = (rowId: string, answer: Change | null): Draft | null => {
    const had = queue.find((c) => c.rowId === rowId)?.draft?.draft;
    const categoryId = rowId === current && categoryTouched ? categoryValue : had?.categoryId;
    const a = answer ?? had?.answer ?? null;
    if (!a && categoryId === undefined) return null;
    return { answer: a, ...(categoryId !== undefined ? { categoryId } : {}) };
  };
  const send = (rowId: string, next: Draft) => {
    void store.saveDraft(rowId, next).then((r) => {
      if (!r.ok) setNotice({ words: r.error, ok: false });
    });
  };
  /** Leaving a card by Back or a jump: what you changed on it stays, as its draft. */
  const keep = () => {
    if (!current) return;
    const w = working.current?.rowId === current ? working.current.answer : null;
    const changedCategory = category?.rowId === current;
    if (w || changedCategory) {
      const next = draftOf(current, w);
      if (next) send(current, next);
    }
  };
  const go = (to: Place | null) => {
    working.current = null;
    setCategory(null);
    setNotice(null);
    setPlace(to);
    window.scrollTo({ top: 0 });
  };
  /** After a card: the next one still to do, or the summary once every card is drafted. */
  const after = (rowId: string) => {
    const next = nextCard(reviewQueue(store.getView()), rowId);
    go(next ? { card: next } : "summary");
  };

  const answer = (change: Change) => {
    if (!current) return;
    const next = draftOf(current, change);
    if (!next) return;
    send(current, next);
    after(current);
  };
  const back = () => {
    const prev = previousCard(queue, current);
    if (!prev) return;
    keep();
    go({ card: prev });
  };
  const skip = () => {
    if (!current) return;
    const next = nextCard(queue, current);
    go(next ? { card: next } : "summary");
  };
  const open = (rowId: string) => {
    if (rowId === current && !showSummary) return;
    keep();
    go({ card: rowId });
  };
  const clear = () => {
    if (!current) return;
    void store.clearDraft(current).then((r) => {
      if (!r.ok) setNotice({ words: r.error, ok: false });
    });
    working.current = null;
    setCategory(null);
    setFresh((n) => n + 1);
  };
  const close = () => {
    keep();
    router.push("/");
  };

  // A draft still on its way to the server would be lost by closing the tab or leaving the page: the browser asks first.
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (store.getPending() > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [store]);

  // ← back, → skip, Esc close (the cards handle their own keys).
  useKeys((event) => {
    if (!plainKey(event) || showSummary) return;
    if (event.key === "ArrowRight") skip();
    else if (event.key === "ArrowLeft") back();
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
  });

  if (stale) {
    return (
      // A change was saved but couldn't be read back: the app's notice says "Saved. Reload to see it." with Reload;
      // this only says why no card shows (and anything the screen still has to say).
      <div data-testid="review-stale" className="flex flex-col items-center gap-4 py-20 text-center">
        <p className="hero text-[2rem] leading-tight">Saved</p>
        <p className="max-w-80 text-muted-foreground">Tab couldn&apos;t read your payments back just now, so the cards wait for a reload.</p>
        {notice && !notice.ok && (
          <p role="alert" data-testid="review-notice" className="max-w-80 text-caption font-medium text-attention">
            {notice.words}
          </p>
        )}
      </div>
    );
  }

  if (queue.length === 0) {
    return (
      <>
        <AllCaughtUp confirmed={confirmed} note={notice && !notice.ok ? notice.words : null} />
        {savedNotice}
      </>
    );
  }

  const column = <QueueColumn queue={queue} current={showSummary ? null : current} counts={counts} onOpen={open} />;

  if (showSummary || !current || !view) {
    return (
      <div data-testid="review-screen" aria-busy={sending || undefined} className="grid gap-x-10 md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
        {column}
        <div className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-4">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => router.push("/")} className="tap -ml-2 inline-flex h-10 w-fit items-center gap-1 rounded-md px-2 text-muted-foreground hover:text-foreground">
              <X className="size-4" aria-hidden />
              Close
            </button>
            {counts.toDo + counts.look > 0 && (
              <button type="button" onClick={() => go({ card: firstCard(queue) ?? queue[0]?.rowId ?? "" })} className="tap -mr-2 inline-flex h-10 items-center gap-1 rounded-md px-2 font-medium text-link">
                Keep reviewing
                <ChevronRight className="size-4" aria-hidden />
              </button>
            )}
          </div>
          {notice && (
            <p role={notice.ok ? "status" : "alert"} data-testid="review-notice" className={cn("text-caption font-medium", notice.ok ? "text-positive" : "text-attention")}>
              {notice.words}
            </p>
          )}
          <Summary
            queue={queue}
            onOpen={open}
            onFailed={(words) => setNotice({ words, ok: false })}
            onConfirmed={(run, lines) => {
              setConfirmed(lines);
              const left = reviewQueue(store.getView());
              // What's left: answers you kept back stay on the summary; otherwise the next card still to do.
              const next = firstCard(left);
              if (!left.some((c) => c.draft) && next) setPlace({ card: next });
              // What was saved, with Undo for 5 seconds; what couldn't be, said on the screen and kept as it was.
              setNotice(run.refused.length ? { words: `${run.refused.length} couldn't be saved: ${run.refused[0]?.error ?? ""}`, ok: false } : null);
              if (run.confirmed.length > 0) {
                setJustSaved({ words: `${run.confirmed.length} saved`, entries: run.entries.map((e) => e.id), drafts: lines.map(({ rowId, draft }) => ({ rowId, draft })) });
              }
            }}
          />
        </div>
        {savedNotice}
      </div>
    );
  }

  const line = draft ? draftLine(tab, view.row.id, draft.draft, yearIn(new Date())) : null;
  const props = {
    draft,
    onAnswer: answer,
    onWorking: (a: Change | null) => {
      working.current = { rowId: view.row.id, answer: a };
    },
    category: view.tie || view.pendingPick ? null : (
      <CategoryRow value={categoryValue} touched={categoryTouched} onPick={(id) => setCategory({ rowId: view.row.id, id })} />
    ),
  };
  const key = `${view.row.id}:${fresh}`;
  const cardFor = () => {
    const initial = draft?.draft.answer;
    if (view.tie) return <TieCard key={key} rowId={view.row.id} onAnswer={answer} initial={initial?.kind === "pickTie" ? initial.pick : null} />;
    if (view.pendingPick) return <PendingPickCard key={key} rowId={view.row.id} onAnswer={answer} initial={initial?.kind === "carryOver" ? initial.fromRowId : null} />;
    if (view.row.amount > 0) return <PaybackCard key={key} view={view} state={planned} {...props} />;
    return <SpendCard key={key} view={view} suggestion={suggestions[view.row.id]} {...props} />;
  };

  return (
    <div data-testid="review-screen" aria-busy={sending || undefined} className="grid gap-x-10 md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
      {column}
      <div className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-4 pb-24 md:pb-0">
        <header className="flex flex-col gap-3">
          {/* The screen's title, for screen readers: the counter and the card say where you are. */}
          <h1 className="sr-only">To review</h1>
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={close} className="tap -ml-2 inline-flex h-11 w-fit items-center gap-1 rounded-md px-2 text-muted-foreground hover:text-foreground">
              <X className="size-4" aria-hidden />
              Close
              <Kbd>Esc</Kbd>
            </button>
            {/* On a phone the counter opens the queue as a sheet; on a laptop the queue is the column beside. */}
            <button
              type="button"
              data-testid="review-progress"
              onClick={() => setSheet(true)}
              aria-label={`Card ${index + 1} of ${queue.length}. Show every card`}
              className="tap inline-flex h-11 items-center gap-1 rounded-full bg-secondary px-3 text-caption font-medium tabular-nums md:pointer-events-none md:bg-transparent md:text-muted-foreground"
            >
              Card {index + 1} of {queue.length}
            </button>
            <div className="-mr-2 flex items-center">
              <button
                type="button"
                onClick={back}
                disabled={index <= 0}
                className="tap inline-flex h-11 w-fit items-center gap-0.5 rounded-md px-2 text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Back
                <Kbd>←</Kbd>
              </button>
              <button type="button" onClick={skip} className="tap inline-flex h-11 w-fit items-center gap-0.5 rounded-md px-2 text-muted-foreground hover:text-foreground">
                Skip
                <ChevronRight className="size-4" aria-hidden />
                <Kbd>→</Kbd>
              </button>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div
              role="progressbar"
              aria-label="Answered"
              aria-valuemin={0}
              aria-valuemax={queue.length}
              aria-valuenow={counts.drafted}
              className="h-1 flex-1 overflow-hidden rounded-full bg-secondary"
            >
              <div className="h-full origin-left rounded-full bg-primary transition-transform duration-200 ease-out" style={{ transform: `scaleX(${queue.length ? counts.drafted / queue.length : 0})` }} />
            </div>
            <span data-testid="review-counts" className="text-caption text-muted-foreground tabular-nums md:hidden">
              {countWords(counts)}
            </span>
            {counts.drafted > 0 && (
              <Button data-testid="open-summary" size="sm" className="tap h-9 rounded-full px-4" onClick={() => go("summary")}>
                Save {counts.drafted}
              </Button>
            )}
          </div>
        </header>

        {index === 0 && counts.drafted === 0 && !notice && <ReviewIntro startDate={tab.state.startDate} />}

        {notice && (
          <p role={notice.ok ? "status" : "alert"} data-testid="review-notice" className={cn("text-center text-caption font-medium", notice.ok ? "text-positive" : "text-attention")}>
            {notice.words}
          </p>
        )}
        <DraftNote draft={draft} what={line?.what ?? null} onClear={clear} />

        <div data-testid="card-slot" data-row-id={view.row.id} data-state={card?.state} className="contents">
          {cardFor()}
        </div>

        <p className="hidden text-center text-caption text-muted-foreground md:block">
          {view.tie || view.pendingPick
            ? "← back · → skip · Esc close"
            : view.row.amount > 0
            ? "1–9 tick shares · ↵ next · N income or a gift · T transfer · ← back · → skip · Esc close"
            : "1–9 pick people · ↵ next · M just me · N not mine · T transfer · ← back · → skip · Esc close"}
        </p>
        <p className="text-center text-caption">
          <Link
            href={`/activity/${encodeURIComponent(view.row.id)}?back=${encodeURIComponent(`/review?row=${view.row.id}`)}`}
            onClick={keep}
            className={cn("hit text-link")}
          >
            More options for this payment
          </Link>
        </p>
      </div>
      <QueueSheet open={sheet} onOpenChange={setSheet} queue={queue} current={current} counts={counts} onOpen={open} />
      {savedNotice}
    </div>
  );
}
