"use client";

import { useSyncExternalStore } from "react";

import { newRun, type DoneCard, type ReviewRun } from "@/lib/tab/review";

/**
 * Your place in To review, kept in this browser tab (sessionStorage): the
 * cards done and skipped this run. Close and Skip keep it, so coming back
 * resumes at the first card left; it's cleared when you leave All caught up.
 * Only row ids and the undo bar's words: never amounts from the bank's JSON.
 */
export const RUN_KEY = "tab.review.run";
/** A run older than this starts again (a new day's review). */
const STALE_MS = 12 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
let cached: { raw: string | null; run: ReviewRun } | null = null;
const empty = newRun(0);
// Where the run lives when this browser won't store it (private mode): this page only.
let memory: ReviewRun | null = null;

function read(): ReviewRun {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(RUN_KEY);
  } catch {
    // storage off: the run lives in memory only (below)
    return memory ?? empty;
  }
  if (cached && cached.raw === raw) return cached.run;
  let run = empty;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<ReviewRun>) : null;
    const fresh = typeof parsed?.startedAt === "number" && Date.now() - parsed.startedAt <= STALE_MS;
    if (parsed && fresh && Array.isArray(parsed.done) && Array.isArray(parsed.skipped) && typeof parsed.startedAt === "number") {
      run = {
        done: parsed.done.filter((d): d is DoneCard => typeof d?.rowId === "string" && typeof d.words === "string" && typeof d.at === "number" && (d.entryId === null || typeof d.entryId === "string")),
        skipped: parsed.skipped.filter((id): id is string => typeof id === "string"), startedAt: parsed.startedAt };
    }
  } catch {
    // a broken entry starts a new run
  }
  cached = { raw, run };
  return run;
}

export function writeRun(run: ReviewRun | null) {
  memory = run;
  try {
    if (run) window.sessionStorage.setItem(RUN_KEY, JSON.stringify(run));
    else window.sessionStorage.removeItem(RUN_KEY);
  } catch {
    // storage off: kept in memory for this page
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The run, and a way to change it. A run that's empty or stale starts now. */
export function useReviewRun(): [ReviewRun, (next: (run: ReviewRun) => ReviewRun) => void] {
  const run = useSyncExternalStore(subscribe, read, () => empty);
  const update = (next: (run: ReviewRun) => ReviewRun) => {
    const current = read();
    const now = Date.now();
    const base = current.startedAt === 0 || now - current.startedAt > STALE_MS ? newRun(now) : current;
    writeRun(next(base));
  };
  return [run, update];
}
