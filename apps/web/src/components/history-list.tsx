"use client";

import { useEffect, useState } from "react";

import type { Who } from "@/lib/labels/state";
import { useTabStore, useTabVersion, type ShownEntry } from "@/lib/tab/store";
import { formatTime } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { isUndone } from "@/lib/tab/views";

const whoWords: Record<Who, string> = { user: "You", rule: "Tab", sync: "Bank" };

/** An entry's "what" as History says it: "Undid: Merged" for an undo (`undid`), the change's own words otherwise. */
export const entryWhat = (entry: { what: string; undid?: boolean }) => (entry.undid ? `Undid: ${entry.what}` : entry.what);


/**
 * A row's saved changes, or your categories', newest first: who, when, before → after, and Undo where it still
 * applies (the server's answer). Read from the server (only the newest `limit`), and again after each change.
 */
export function HistoryList({
  rowId,
  about,
  limit,
  empty = "No changes yet.",
}: {
  /** Only changes about this row. */
  rowId?: string;
  /** Or only changes to your categories, or to your rules. */
  about?: "categories" | "rules";
  limit?: number;
  empty?: string;
}) {
  const thisYear = useThisYear();
  const store = useTabStore();
  const version = useTabVersion();
  const [entries, setEntries] = useState<ShownEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    store.history({ ...(rowId ? { rowId } : {}), ...(about ? { about } : {}), ...(limit ? { limit } : {}) }).then(
      (read) => live && setEntries(read.entries),
      () => live && setError("History couldn't be loaded. Reload to try again."),
    );
    return () => {
      live = false;
    };
  }, [store, rowId, about, limit, version]);

  if (entries === null) {
    return error ? (
      <p role="alert" className="text-caption text-destructive">
        {error}
      </p>
    ) : (
      <p className="text-caption text-muted-foreground">Loading history…</p>
    );
  }
  const shown = [...entries].reverse();
  if (shown.length === 0) return <p className="text-caption text-muted-foreground">{empty}</p>;
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col" aria-label="History">
        {shown.map((entry) => (
          <li key={entry.id} data-testid="history-entry" className="flex items-start gap-3 border-l-2 py-2 pl-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-caption text-muted-foreground">
                <span className="font-medium text-foreground">{whoWords[entry.who]}</span> · {formatTime(entry.at, thisYear)}
                {isUndone(entries, entry.id) && " · undone"}
              </p>
              <p className="text-body">
                {entry.on && <span data-testid="history-on" className="font-medium">{entry.on} · </span>}
                <span className="font-medium">{entryWhat(entry)}:</span>{" "}
                {entry.before === entry.after ? (
                  entry.after
                ) : (
                  <>
                    <span className="text-muted-foreground">{entry.before}</span> → {entry.after}
                  </>
                )}
              </p>
              {entry.letGo && (
                <p data-testid="history-let-go" className="text-caption text-muted-foreground">
                  Undoing it, {entry.letGo}.
                </p>
              )}
              {!entry.undoable && entry.heldBack && (
                <p data-testid="undo-held-back" className="text-caption text-muted-foreground">
                  {entry.heldBack}
                </p>
              )}
            </div>
            {entry.undoable && (
              <button
                type="button"
                aria-label={`Undo ${entryWhat(entry).toLowerCase()}: ${entry.after}`}
                className="tap h-10 shrink-0 rounded-md px-3 text-caption font-medium text-link hover:bg-accent"
                onClick={() => void store.undo(entry.id).then((outcome) => setError(outcome.ok ? "" : outcome.error))}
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
