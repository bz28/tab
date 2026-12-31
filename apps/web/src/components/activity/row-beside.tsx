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
  onUse,
  onMoved,
}: {
  rowId: string;
  hrefOf: (rowId: string) => string;
  /** The moment you touch or tab into the panel, before anything in it can change the row: its row, so the list keeps it beside it whatever an edit does to the list. */
  onUse: (rowId: string) => void;
  onMoved: (rowId: string) => void;
}) {
  const store = useTabStore();
  const notice = useRowNotice(store);
  const { say } = notice;
  return (
    <aside aria-label="Selected row" data-testid="row-panel" className="sticky top-6 max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-[18px] border bg-card p-5"
      // Every way in (a tap, a click, Tab) pins the row first, whichever path then changes it: an edit, the Change sheet, Delete.
      onPointerDownCapture={() => onUse(rowId)}
      onFocusCapture={() => onUse(rowId)}
    >
      <RowDetail
        key={rowId}
        rowId={rowId}
        embedded={{
          href: hrefOf(rowId),
          notice,
          onMoved: (id, entryId, said) => {
            onMoved(id);
            say(SAID[said], () => store.undo(entryId));
          },
        }}
      />
      <RowNotice notice={notice.notice} onUndo={(id) => void notice.undo(id)} />
    </aside>
  );
}
