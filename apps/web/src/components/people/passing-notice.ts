"use client";

import { useEffect, useState } from "react";

import type { Notice } from "@/components/sheets/use-change";

/**
 * The person page's one notice, floating above the tab bar like a row screen's, lives as a row screen's does
 * (DESIGN.md): what a change did, with Undo, for 5 seconds, then gone, so it never sits over the history's last line;
 * a refusal stays. Each save is the next change: once one starts (`busy`), the notice before it is done, so a refusal
 * said in its own sheet never brings the one before it back. Only this page's notice: the sheets keep theirs.
 */
export function usePassingNotice(notice: Notice | null, busy: boolean): Notice | null {
  // The notices that are over: timed out, or overtaken by a save that started after them.
  const [over, setOver] = useState<ReadonlySet<Notice>>(new Set());
  const [last, setLast] = useState<Notice | null>(null);
  if (notice && notice !== last) setLast(notice);
  if (busy && last && !over.has(last)) setOver(new Set(over).add(last));
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setOver((o) => new Set(o).add(notice)), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  return notice && !over.has(notice) ? notice : null;
}
