"use client";

import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AddedRowSheet } from "@/components/activity/added-row-sheet";
import { Section, type RowChange } from "@/components/activity/row-sections";
import { HistoryList } from "@/components/history-list";
import { Term } from "@/components/info-tip";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { addedRowOf } from "@/lib/labels/state";
import { useTabStore, useTabVersion, useTabView, type HistoryEntry } from "@/lib/tab/store";
import { undoRefusal } from "@/lib/labels/apply";
import { addedRowHref, addedRowNow, blockingEntries, canUndo, type RowView } from "@/lib/tab/views";

/**
 * On a row you added: what it counts in, and its two buttons, Change and
 * Delete, which only these rows have (the bank's stay as it sent them).
 * Delete asks once, saying what comes off with it; Undo brings it all back.
 */
export function AddedRowSection({ view, onChange }: { view: RowView; onChange: RowChange }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const value = addedRowOf(view.row);
  if (!value) return null;
  const out = value.amount < 0;
  const split = view.labels.shares.some((s) => s.person !== "me");
  return (
    <Section title={<Term name="addedByYou" />}>
      <p data-testid="added-row-note" className="text-caption text-muted-foreground">
        {out ? (
          <>
            You added this, so it&apos;s not in <Term name="yourSpend" label="your spend" /> or <Term name="totalPaid" label="total paid" />: that money counted when it
            left your bank. Split it, and what friends owe on it counts in <Term name="owedToYou" label="owed to you" />.
          </>
        ) : (
          <>You added this money in. Link it to what someone owes you, or make it Income.</>
        )}
      </p>
      {deleting ? (
        <div role="group" aria-label="Delete this payment" data-testid="delete-confirm" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <p>
            Delete <span className="font-medium">{value.name}</span>?{" "}
            {out && split ? "Its split and any paybacks linked to it come off too. " : ""}
            {!out && view.left !== null && view.left < value.amount ? "What it paid back comes off too. " : ""}You can undo it.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" onClick={() => void onChange({ kind: "deleteRow", rowId: view.row.id })}>
              Delete it
            </Button>
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
            Change
          </Button>
          <Button variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}>
            <Trash2 aria-hidden />
            Delete
          </Button>
        </div>
      )}
      {editing && <AddedRowSheet open onOpenChange={setEditing} editing={{ rowId: view.row.id, value }} />}
    </Section>
  );
}

/**
 * A row's screen when the row isn't here. Its history (every version's) says why: a row you added that's now
 * another version (you changed it, or undid a change) opens that version, saying what moved it, with Undo; one
 * deleted (or whose Add you undid) says so, with its history and Undo; anything else isn't here. Worked out from
 * what's saved, so it holds however the row moved: a sheet, a notice's Undo, the history's, or an old address.
 */
export function RowGone({ rowId, backHref, listQuery }: { rowId: string; backHref: string; listQuery: string }) {
  const tab = useTabView();
  const store = useTabStore();
  const version = useTabVersion();
  const router = useRouter();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  // Every entry, for what changed since on other payments and people (only read once this row is gone).
  const [all, setAll] = useState<HistoryEntry[] | null>(null);
  useEffect(() => {
    let live = true;
    store.history(rowId).then(
      (found) => live && setEntries(found),
      () => live && setEntries([]),
    );
    store.history().then(
      (found) => live && setAll(found),
      () => live && setAll([]),
    );
    return () => {
      live = false;
    };
  }, [store, rowId, version]);
  const now = entries ? addedRowNow(tab, entries) : null;
  const moved = now && "rowId" in now ? now : null;
  const target = moved ? addedRowHref(moved.rowId, moved.entry.id, moved.entry.undoes ? "undone" : "edited", listQuery) : null;
  useEffect(() => {
    if (target) router.replace(target, { scroll: false });
  }, [target, router]);

  const back = (
    <Button asChild variant="outline">
      <Link href={backHref}>Back to Activity</Link>
    </Button>
  );
  const header = (title: string) => <PageHeader title={title} back={{ href: backHref, label: "Activity" }} />;
  if (entries === null || moved) return header("Row");
  if (now && "gone" in now) {
    // The write path's own answer: null when Undo works, else why not (the same call History's button makes).
    const refused = undoRefusal(tab.state, now.gone.patches);
    const undoable = refused === null;
    // What changed since, so Undo can't put it back as it was: each change, with its own Undo, from every entry.
    const blockers = undoable || !all ? [] : blockingEntries(all, now.gone);
    return (
      <div className="flex flex-col gap-6">
        {header(now.name)}
        <EmptyState
          title={now.gone.what === "Deleted" ? "Deleted" : "Gone"}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {/* What took it away, undone in one tap: the newest change, while it still can be. */}
              {undoable && <Button onClick={() => void store.undo(now.gone.id)}>Undo</Button>}
              {back}
            </div>
          }
        >
          <p>
            {now.gone.what === "Deleted" ? "This payment you added is gone, with its split and links." : "You undid adding this payment."}
            {/* Undo is promised only while it works; otherwise it names where the change since is, to undo it there. */}
            {undoable ? (now.gone.what === "Deleted" ? " Undo brings all of it back." : " Undo brings it back.") : null}
          </p>
          {!undoable && (
            <div data-testid="undo-blocked" className="mt-3 flex flex-col gap-2">
              {blockers.length > 0 ? (
                <>
                  <p>It can&apos;t come back as it was until you undo what changed since:</p>
                  <ul className="flex flex-col gap-2 text-left">
                    {blockers.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-3 rounded-lg bg-secondary px-3 py-2 text-caption text-foreground">
                        <span className="min-w-0">
                          <span className="font-medium">{e.what}:</span> {e.before} → {e.after}
                        </span>
                        {canUndo(tab.state, e) && (
                          <Button variant="ghost" size="sm" className="shrink-0 text-link" onClick={() => void store.undo(e.id)} aria-label={`Undo ${e.what.toLowerCase()}`}>
                            Undo
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>{`It can't come back as it was: ${(refused ?? "").charAt(0).toLowerCase()}${(refused ?? "").slice(1)}`}</p>
              )}
            </div>
          )}
        </EmptyState>
        <Section title="History">
          <HistoryList rowId={rowId} limit={3} />
        </Section>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {header("Row")}
      <EmptyState title="This row isn't here" action={back}>
        <p>It may have been removed by the bank.</p>
      </EmptyState>
    </div>
  );
}
