"use client";

import { useState } from "react";

import { useTabState, useTabStore } from "@/lib/tab/store";
import { canUndo, type HistoryEntry, type Who } from "@/lib/tab/state";

const whoWords: Record<Who, string> = { user: "You", rule: "Tab", sync: "Bank" };

const when = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
/** "Dec 28, 10:52 PM", in New York time. */
export const formatWhen = (iso: string) => when.format(new Date(iso)).replace(/\u202f/g, " ");

/** Every change, newest first: who, when, before → after, and Undo where it still applies. */
export function HistoryList({ entries, empty = "No changes yet." }: { entries: HistoryEntry[]; empty?: string }) {
  const state = useTabState();
  const store = useTabStore();
  const [error, setError] = useState("");
  if (entries.length === 0) return <p className="text-caption text-muted-foreground">{empty}</p>;
  // Undone while the undo that put it back still stands (an undo of the undo brings it back).
  const undone = new Set(state.history.filter((e) => e.undoes && canUndo(state, e.id)).map((e) => e.undoes));
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col" aria-label="History">
        {entries.map((entry) => (
          <li key={entry.id} data-testid="history-entry" className="flex items-start gap-3 border-l-2 py-2 pl-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-caption text-muted-foreground">
                <span className="font-medium text-foreground">{whoWords[entry.who]}</span> · {formatWhen(entry.at)}
                {undone.has(entry.id) && " · undone"}
              </p>
              <p className="text-body">
                <span className="font-medium">{entry.what}:</span>{" "}
                {entry.before === entry.after ? (
                  entry.after
                ) : (
                  <>
                    <span className="text-muted-foreground">{entry.before}</span> → {entry.after}
                  </>
                )}
              </p>
            </div>
            {canUndo(state, entry.id) && (
              <button
                type="button"
                aria-label={`Undo ${entry.what.toLowerCase()}: ${entry.after}`}
                className="h-10 shrink-0 rounded-md px-3 text-caption font-medium text-primary hover:bg-accent"
                onClick={() => {
                  const outcome = store.undo(entry.id);
                  setError(outcome.ok ? "" : outcome.error);
                }}
              >
                Undo
              </button>
            )}
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
