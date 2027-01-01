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
import { useTabStore, useTabVersion, type ShownHistory } from "@/lib/tab/store";
import { addedRowHref, addedRowNow, type RowView } from "@/lib/tab/views";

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
export function RowGone({
  rowId,
  backHref,
  listQuery,
  onMoved,
}: {
  rowId: string;
  backHref: string;
  listQuery: string;
  /** Beside Activity's list: follow the row there (the panel opens its next version, saying so) instead of opening its screen. */
  onMoved?: (rowId: string, entryId: string, said: "edited" | "undone") => void;
}) {
  const store = useTabStore();
  const version = useTabVersion();
  const router = useRouter();
  const [read, setRead] = useState<ShownHistory | null>(null);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    let live = true;
    store.history({ rowId }).then(
      (found) => live && setRead(found),
      () => live && setRead({ entries: [], here: [] }),
    );
    return () => {
      live = false;
    };
  }, [store, rowId, version]);
  const entries = read?.entries ?? null;
  // Which of its versions is here now is the server's answer (`here`), over your whole history.
  const now = read ? addedRowNow((id) => read.here.includes(id), read.entries) : null;
  const moved = now && "rowId" in now ? now : null;
  const target = moved ? addedRowHref(moved.rowId, moved.entry.id, moved.entry.undoes ? "undone" : "edited", listQuery) : null;
  const said = moved?.entry.undoes ? "undone" : "edited";
  const movedTo = moved?.rowId ?? null;
  const movedBy = moved?.entry.id ?? null;
  useEffect(() => {
    if (!movedTo || !movedBy) return;
    if (onMoved) onMoved(movedTo, movedBy, said);
    else if (target) router.replace(target, { scroll: false });
  }, [movedTo, movedBy, onMoved, said, target, router]);

  const back = (
    <Button asChild variant="outline">
      <Link href={backHref}>Back to Activity</Link>
    </Button>
  );
  // Beside the list, a heading of its own (the page has Activity's); on its screen, the page's.
  const header = (title: string) =>
    onMoved ? <h2 className="text-title font-semibold">{title}</h2> : <PageHeader title={title} back={{ href: backHref, label: "Activity" }} />;
  if (entries === null || moved) return header("Row");
  if (now && "gone" in now) {
    // Whether the write path would undo it: the server's answer, the same History's button reads.
    const undoable = read?.entries.find((e) => e.id === now.gone.id)?.undoable ?? false;
    // A Delete (or its redo), never the undo of one ("undid" a change is a flag, not words).
    const deleted = now.gone.what === "Deleted" && !now.gone.undid;
    return (
      <div className="flex flex-col gap-6">
        {header(now.last?.name ?? "Row")}
        <EmptyState
          title={deleted ? "Deleted" : "Gone"}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {/* What took it away, undone in one tap: the newest change, while it still can be. */}
              {undoable && <Button onClick={() => void store.undo(now.gone.id)}>Undo</Button>}
              {back}
            </div>
          }
        >
          <p>
            {deleted ? "This payment you added is gone, with its split and links." : "You undid adding this payment."}
            {/* Undo is promised only while it works (`canUndo`, the write path's own answer). */}
            {undoable ? (deleted ? " Undo brings all of it back." : " Undo brings it back.") : null}
          </p>
          {/* Something changed since (a payback's flag answered, someone on its split removed): say so plainly, and offer the
              way on that always works, adding it again with its amount, day, name and how you paid. */}
          {!undoable && (
            <div data-testid="undo-blocked" className="mt-3 flex flex-col items-center gap-3">
              <p>Something it was linked to, or someone on its split, changed since, so it can&apos;t come back as it was. Add it again to start over.</p>
              {now.last && (
                <Button variant="outline" onClick={() => setAgain(true)}>
                  Add it again
                </Button>
              )}
            </div>
          )}
        </EmptyState>
        <Section title="History">
          <HistoryList rowId={rowId} limit={3} />
        </Section>
        {again && now.last && <AddedRowSheet open onOpenChange={setAgain} from={now.last} />}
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
