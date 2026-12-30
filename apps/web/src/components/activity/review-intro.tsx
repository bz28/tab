"use client";

import { X } from "lucide-react";
import { useSyncExternalStore } from "react";

import { startWords } from "@/lib/tab/views";

/** Where this browser remembers you've read the note. */
export const INTRO_KEY = "tab.review-intro.seen";

const listeners = new Set<() => void>();
function seen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return true; // storage off (private mode): don't nag on every visit
  }
}

/**
 * The one-time note at the top of To review (G14): your last week is here so
 * you can try Tab straight away, and older history is as the bank labeled it.
 * Shown until you close it, once per browser. Hidden while the page is
 * rendered on the server, so nothing jumps.
 */
export function ReviewIntro({ startDate }: { startDate: string }) {
  const hidden = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    seen,
    () => true,
  );
  if (hidden || !startDate) return null;
  const close = () => {
    try {
      window.localStorage.setItem(INTRO_KEY, "1");
    } catch {
      // storage off: it goes for this visit only
    }
    for (const listener of listeners) listener();
  };
  return (
    <div role="note" data-testid="review-intro" className="flex items-start gap-3 rounded-2xl border bg-card p-4">
      <p className="flex-1 text-body">
        <span className="font-medium">
          Everything from {startWords(startDate)} on is here to review (the week before you connected, and since), so you can try Tab
          right away.
        </span>{" "}
        <span className="text-muted-foreground">
          Older history is shown as your bank labeled it. You can still open and change any of it.
        </span>
      </p>
      <button
        type="button"
        onClick={close}
        aria-label="Got it, hide this note"
        className="tap -m-1 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
