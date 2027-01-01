"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { PendingPickCard } from "@/components/activity/pending-pick-card";
import { ReviewIntro } from "@/components/activity/review-intro";
import { PairCheckCard } from "@/components/activity/pair-check-card";
import { PostedAsCard } from "@/components/activity/posted-as-card";
import { TieCard } from "@/components/activity/tie-card";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import type { Draft } from "@/lib/labels/drafts";
import { useThisYear } from "@/lib/tab/today";
import { asksForCategory, cardKind, draftLine, firstCard, nextCard, plannedState, backTarget, queueCounts, readyToSave, reviewQueue, skippedLast } from "@/lib/tab/review";
import { useReviewSession } from "@/lib/tab/review-session";
import { undoOfSave, useTabStore, useTabView, type ConfirmRun } from "@/lib/tab/store";
import { rowById } from "@/lib/tab/views";
import { useKeys } from "@/lib/use-now";
import { cn } from "@/lib/utils";

import { CategoryRow, DraftNote, Kbd, KeyHints, plainKey } from "./parts";
import { PaybackCard } from "./payback-card";
import { countWords, QueueColumn, QueueSheet } from "./queue";
import { SpendCard } from "./spend-card";
import { AllCaughtUp, Saved, Summary, type SavedLine } from "./summary";
import { formatCount } from "@/lib/counts";

/** Where you are: a card, or the summary. */
type Place = { card: string } | "summary";

/**
 * To review, one card at a time, as drafts. Answering a card drafts it and
 * shows the next card still to do; answers change the numbers when you save.
 * Next, Back, Skip and jumping (the list on a laptop, the counter's sheet on
 * a phone) move freely, and leaving a card you changed keeps what you did as
 * its draft. Save is one tap wherever it is (the header, the summary once
 * nothing waits, the app-wide bar's `?save=1`): it writes every answer ready
 * (`readyToSave`) through the one write path in one batch, then shows what it
 * saved, with Undo. Drafts live on the server, so Close, reload or another
 * device carry on where you were.
 */
export function ReviewScreen() {
  const tab = useTabView();
  const thisYear = useThisYear();
  const store = useTabStore();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get("row");
  // "Save them together" on a payment's screen opens the summary; every Save button elsewhere saves at once (`?save=1`).
  const askedSummary = params.get("summary") === "1";
  const askedSave = params.get("save") === "1";
  // Cards you skipped this sitting wait after the rest (`skippedLast`), so the one you can't answer never comes back first.
  const session = useReviewSession();
  const skipped = session.skipped;
  const queue = useMemo(() => skippedLast(reviewQueue(tab), skipped), [tab, skipped]);
  const counts = queueCounts(queue);
  // How many one Save saves now: the same rule Save runs (`readyToSave`).
  const ready = readyToSave(tab, queue, thisYear).going.length;
  const stale = useSyncExternalStore(store.subscribe, store.getStale, store.getStale);
  // Drafts on their way to the server: the screen says it's busy until they land.
  const sending = useSyncExternalStore(store.subscribe, store.getPending, store.getPending) > 0;

  // Where you are; none yet: the first card still waiting, worked out as the queue is (skips are read after the first render).
  const [place, setPlace] = useState<Place | null>(() => {
    if (asked && queue.some((c) => c.rowId === asked)) return { card: asked };
    if (askedSummary && queue.some((c) => c.draft)) return "summary";
    return null;
  });
  const [notice, setNotice] = useState<{ words: string; ok: boolean } | null>(null);
  // What the last Save saved, shown as its confirmation until you go on (with Undo: every answer back, not saved yet).
  const [saved, setSaved] = useState<{ lines: SavedLine[]; run: ConfirmRun; undo: (() => ReturnType<typeof store.undoSave>) | undefined } | null>(null);
  const [saving, setSaving] = useState(false);
  /** Save, the one step: every answer ready, at once, then what it saved. */
  const saveAll = async () => {
    if (saving) return;
    const now = store.getView();
    const { lines, going } = readyToSave(now, reviewQueue(now), thisYear);
    if (going.length === 0) return setNotice({ words: "Nothing is ready to save yet.", ok: false });
    setSaving(true);
    setNotice(null);
    const run = await store.confirm(going);
    setSaving(false);
    if ("failed" in run) return setNotice({ words: run.failed, ok: false });
    const kept = lines.filter((l) => run.confirmed.includes(l.rowId)).map(({ blocked: _, ...l }) => l);
    if (run.confirmed.length === 0) return setNotice({ words: `${formatCount(run.refused.length)} couldn't be saved: ${run.refused[0]?.error ?? ""}`, ok: false });
    setSaved({ lines: kept, run, undo: undoOfSave(store, run, kept) });
    window.scrollTo({ top: 0 });
  };
  // Arrived from a Save button elsewhere: save once, and take it off the address so a reload doesn't ask again. Only
  // the address changes (the browser's history, which the router follows): a router navigation would read the screen
  // on the server while the save runs, and that read, from before the save, would land after the save's own read-back
  // and put the saved cards back ("Keep reviewing · 34 left" with 33 to do).
  const savedOnArrival = useRef(false);
  useEffect(() => {
    if (!askedSave || savedOnArrival.current) return;
    savedOnArrival.current = true;
    window.history.replaceState(null, "", "/review");
    void saveAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [askedSave]);
  const undoSave = async () => {
    const undo = saved?.undo;
    if (!undo) return;
    const result = await undo();
    if (!result.ok) return setNotice({ words: result.error, ok: false });
    setSaved(null);
    // Exactly as before Save: the summary, with every answer back.
    setPlace("summary");
    setNotice({ words: `Undone: ${formatCount(result.restored)} not saved yet`, ok: true });
  };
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

  // Each card's suggestion, by the ledger's rule over your whole history (worked out on the server for every card).
  const suggestions = tab.suggestions;
  // A money-in card reads your state with the other cards' drafts on top: the shares a drafted split makes.
  const planned = useMemo(() => (view && view.row.amount > 0 ? plannedState(tab, view.row.id) : tab.state), [tab, view]);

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
  // The cards you left this visit, oldest first: Back goes to where you came from (`backTarget`).
  const [trail, setTrail] = useState<string[]>([]);
  const go = (to: Place | null, how: "forward" | "back" = "forward") => {
    const from = current;
    if (how === "forward" && from && to !== "summary" && to && to.card !== from) setTrail((t) => [...t, from]);
    working.current = null;
    setCategory(null);
    setNotice(null);
    setPlace(to);
    window.scrollTo({ top: 0 });
  };
  /** After a card: the next one still to do, or the summary once every card is drafted. */
  const after = (rowId: string) => {
    const left = skipped.filter((id) => id !== rowId);
    session.unskip(rowId);
    const next = nextCard(skippedLast(reviewQueue(store.getView()), left), rowId);
    go(next ? { card: next } : "summary");
  };

  const answer = (change: Change) => {
    if (!current) return;
    const next = draftOf(current, change);
    if (!next) return;
    send(current, next);
    after(current);
  };
  const backTo = backTarget(trail, queue, current);
  const back = () => {
    if (!backTo) return;
    keep();
    setTrail((t) => t.slice(0, backTo.at));
    go({ card: backTo.card }, "back");
  };
  /** Skip: this card goes after the rest for the sitting, marked Skipped, and the next one waiting shows. */
  const skip = () => {
    if (!current) return;
    session.skip(current);
    const next = nextCard(skippedLast(reviewQueue(store.getView()), [...skipped.filter((id) => id !== current), current]), current);
    go(next ? { card: next } : "summary");
  };
  /** A card picked from the list: it opens, and the keys go to it (↵ answers it, not the list item again). */
  const open = (rowId: string) => {
    if (rowId === current && !showSummary) return focusCard();
    // Opened on purpose: it isn't skipped any more (skip it again and it goes last again).
    session.unskip(rowId);
    keep();
    go({ card: rowId });
    focusNext.current = true;
  };
  const focusNext = useRef(false);
  const slotRef = useRef<HTMLDivElement>(null);
  const focusCard = () => slotRef.current?.querySelector<HTMLElement>('[data-testid="review-card"], [data-testid="tie-card"], [data-testid="pending-pick-card"], [data-testid="pair-check-card"]')?.focus({ preventScroll: true });
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    // After the frame the new card is drawn in (its own effects included), so nothing it mounts takes focus after.
    window.requestAnimationFrame(focusCard);
  });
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

  const column = <QueueColumn queue={queue} current={saved || showSummary ? null : current} counts={counts} onOpen={open} />;

  if (saved) {
    // The queue as read back after the save: the same count the To review tab shows (`queueCounts`).
    const left = counts.left;
    return (
      <div data-testid="review-screen" className="grid gap-x-10 md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
        {queue.length > 0 ? column : <div className="hidden md:block" />}
        <div className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-4 pb-8">
          {notice && (
            <p role={notice.ok ? "status" : "alert"} data-testid="review-notice" className={cn("text-caption font-medium", notice.ok ? "text-positive" : "text-attention")}>
              {notice.words}
            </p>
          )}
          <Saved
            lines={saved.lines}
            changes={saved.run.changes}
            refused={saved.run.refused}
            left={left}
            onUndo={saved.undo ? () => void undoSave() : undefined}
            onNext={() => {
              setSaved(null);
              const next = firstCard(queue);
              go(next ? { card: next } : "summary");
            }}
          />
        </div>
      </div>
    );
  }

  if (queue.length === 0) return <AllCaughtUp note={notice && !notice.ok ? notice.words : null} />;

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
          <Summary queue={queue} onOpen={open} onSave={() => void saveAll()} busy={saving} />
        </div>
      </div>
    );
  }

  const line = draft ? draftLine(tab, view.row.id, draft.draft, thisYear) : null;
  const props = {
    draft,
    onAnswer: answer,
    onWorking: (a: Change | null) => {
      working.current = { rowId: view.row.id, answer: a };
    },
    category: view.tie || view.pendingPick || view.postedAs || view.pairCheck ? null : (
      <CategoryRow value={categoryValue} touched={categoryTouched} suggested={tab.likely[view.row.id] ?? []} spending={asksForCategory(view, draft?.draft.answer)} onPick={(id) => setCategory({ rowId: view.row.id, id })} />
    ),
  };
  const key = `${view.row.id}:${fresh}`;
  const cardFor = () => {
    const initial = draft?.draft.answer;
    // One rule for which card a row gets (`cardKind`): Link on a row screen reads it too.
    const kind = cardKind(view);
    if (kind === "tie") return <TieCard key={key} rowId={view.row.id} onAnswer={answer} initial={initial?.kind === "pickTie" ? initial.pick : null} />;
    if (kind === "pairCheck") return <PairCheckCard key={key} rowId={view.row.id} onAnswer={answer} />;
    if (kind === "postedAs") return <PostedAsCard key={key} rowId={view.row.id} onAnswer={answer} />;
    if (kind === "pendingPick") return <PendingPickCard key={key} rowId={view.row.id} onAnswer={answer} initial={initial?.kind === "carryOver" ? initial.fromRowId : null} />;
    if (kind === "payback") return <PaybackCard key={key} view={view} state={planned} {...props} />;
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
            <div className="-mr-2 flex items-center">
              <button
                type="button"
                onClick={back}
                disabled={!backTo}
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
          <div className={cn("flex min-w-0 items-center justify-end gap-3", ready === 0 && "md:hidden")}>
            {/* The one counter, on its own line on a phone (it opens the queue as a sheet); on a laptop the column beside says it. */}
            <button
              type="button"
              data-testid="review-progress"
              data-left={queue.length}
              onClick={() => setSheet(true)}
              aria-label={`${countWords(counts)}. Show every card`}
              className="tap mr-auto inline-flex h-11 min-w-0 items-center rounded-full bg-secondary px-3 text-caption font-medium tabular-nums md:hidden"
            >
              <span className="truncate">{countWords(counts)}</span>
            </button>

            {ready > 0 && (
              // One tap: it saves every answer ready, then shows what it saved (the summary is for the end of a run).
              <Button data-testid="save-all" size="sm" className="tap h-9 rounded-full px-4" aria-busy={saving || undefined} onClick={() => void saveAll()}>
                {saving ? "Saving…" : `Save ${formatCount(ready)}`}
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

        <div ref={slotRef} data-testid="card-slot" data-row-id={view.row.id} data-state={card?.state} className="contents">
          {cardFor()}
        </div>

        {/* A money-out or money-in card says its own keys (only what it has); a match or a pair to check has just these. */}
        {(view.tie || view.pendingPick || view.postedAs || view.pairCheck) && <KeyHints keys={[]} />}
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
    </div>
  );
}
