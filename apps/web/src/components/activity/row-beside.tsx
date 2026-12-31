"use client";

import { RowDetail } from "@/components/activity/row-detail";
import { RowNotice, useRowNotice } from "@/components/activity/row-sections";
import { useTabStore } from "@/lib/tab/store";
import { SAID } from "@/lib/tab/views";

/**
 * A laptop's panel beside Activity's list: the picked row, all of it (its own screen's content), editable
 * here. Its notice lives here, not with the row, so an edit that takes the row out of the list, or a row you
 * added that moves to its next version (the panel follows it, `onMoved`), still says Saved, with Undo.
 */
export function RowBeside({
  rowId,
  hrefOf,
  onEdit,
  onMoved,
}: {
  rowId: string;
  hrefOf: (rowId: string) => string;
  /** Before an edit is sent: the row it's on, so the list keeps it beside it whatever the edit does to the list. */
  onEdit: (rowId: string) => void;
  onMoved: (rowId: string) => void;
}) {
  const store = useTabStore();
  const own = useRowNotice(store);
  const { say } = own;
  const notice = {
    ...own,
    change: (c: Parameters<typeof own.change>[0]) => {
      onEdit(rowId);
      return own.change(c);
    },
  };
  return (
    <aside aria-label="Selected row" data-testid="row-panel" className="sticky top-6 max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-[18px] border bg-card p-5">
      <RowDetail
        key={rowId}
        rowId={rowId}
        embedded={{
          href: hrefOf(rowId),
          notice,
          onMoved: (id, entryId, said) => {
            onMoved(id);
            say({ text: SAID[said], undo: entryId });
          },
        }}
      />
      <RowNotice notice={notice.notice} onUndo={(id) => void notice.undo(id)} />
    </aside>
  );
}
