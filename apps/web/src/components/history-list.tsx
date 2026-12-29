"use client";

import { useEffect, useState } from "react";

import type { Who } from "@/lib/labels/state";
import { useTabStore, useTabVersion, useTabView, type HistoryEntry } from "@/lib/tab/store";
import { canUndo, isUndone } from "@/lib/tab/views";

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

/**
 * Every saved change, newest first: who, when, before → after, and Undo
 * where it still applies. Read from the server, and again after each change.
 */
export function HistoryList({
  rowId,
  only,
  limit,
  empty = "No changes yet.",
}: {
  /** Only changes about this row. */
  rowId?: string;
  /** Only changes this says yes to. */
  only?: (entry: HistoryEntry) => boolean;
  limit?: number;
  empty?: string;
}) {
  const { state } = useTabView();
  const store = useTabStore();
  const version = useTabVersion();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    store.history(rowId).then(
      (all) => live && setEntries(all),
      () => live && setError("History couldn't be loaded. Reload to try again."),
    );
    return () => {
      live = false;
    };
  }, [store, rowId, version]);

  if (entries === null) {
    return error ? (
      <p role="alert" className="text-caption text-destructive">
        {error}
      </p>
    ) : (
      <p className="text-caption text-muted-foreground">Loading history…</p>
    );
  }
  const shown = entries
    .filter((e) => !only || only(e))
    .reverse()
    .slice(0, limit);
  if (shown.length === 0) return <p className="text-caption text-muted-foreground">{empty}</p>;
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col" aria-label="History">
        {shown.map((entry) => (
          <li key={entry.id} data-testid="history-entry" className="flex items-start gap-3 border-l-2 py-2 pl-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-caption text-muted-foreground">
                <span className="font-medium text-foreground">{whoWords[entry.who]}</span> · {formatWhen(entry.at)}
                {isUndone(entries, entry.id) && " · undone"}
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
            {canUndo(state, entry) && (
              <button
                type="button"
                aria-label={`Undo ${entry.what.toLowerCase()}: ${entry.after}`}
                className="tap h-10 shrink-0 rounded-md px-3 text-caption font-medium text-primary hover:bg-accent"
                onClick={async () => {
                  const outcome = await store.undo(entry.id);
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
