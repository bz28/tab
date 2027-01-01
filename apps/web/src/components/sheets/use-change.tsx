"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import type { Change, ChangeKind } from "@/lib/labels/changes";
import type { Preview } from "@/lib/labels/sheets";
import * as actions from "@/lib/server/labels/actions";
import type { ChangeResult } from "@/lib/server/labels/write-path";
import { failed } from "@/lib/tab/failed";
import { cn } from "@/lib/utils";

/**
 * What a change would do, asked of the server as you edit (planned and
 * checked by the write path, never saved). The screen shows these numbers;
 * it does no money math itself. `base` is what the sheet was read from, so a
 * preview is asked again once a save changes it.
 */
export function usePreview(change: Change | null, base: string): { preview: Preview | null; checking: boolean } {
  const key = change ? JSON.stringify([change, base]) : "";
  const [answer, setAnswer] = useState<{ key: string; preview: Preview } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const [asked] = JSON.parse(key) as [Change, string];
    const timer = setTimeout(() => {
      actions
        .preview(asked)
        .then((preview) => live && setAnswer({ key, preview }))
        .catch(() => live && setAnswer({ key, preview: { ok: false, error: "Couldn't check that. Try again" } }));
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key]);
  const current = answer && answer.key === key ? answer.preview : null;
  return { preview: key ? current : null, checking: !!key && !current };
}

export interface Notice {
  text: string;
  error?: boolean;
  /** The history entry Undo puts back. */
  undo?: string;
}

/** The server action (the one write path) for each change the sheets make. */
const actionFor: { [K in ChangeKind]?: (input: Omit<Extract<Change, { kind: K }>, "kind">) => Promise<ChangeResult> } = {
  splitEven: actions.splitEven,
  splitCustom: actions.splitCustom,
  justMe: actions.justMe,
  notMine: actions.notMine,
  removePerson: actions.removePerson,
  createPerson: actions.createPerson,
  link: actions.link,
  linkToPerson: actions.linkToPerson,
  unlink: actions.unlink,
  paidInCash: actions.paidInCash,
  onMe: actions.onMe,
  unsettle: actions.unsettle,
  setRestIsIncome: actions.setRestIsIncome,
  notPayback: actions.notPayback,
  paidBackFor: actions.paidBackFor,
  refund: actions.refund,
  setType: actions.setType,
  pairTransfer: actions.pairTransfer,
  unpair: actions.unpair,
  // People
  renamePerson: actions.renamePerson,
  forgetName: actions.forgetName,
  setVenmoHandle: actions.setVenmoHandle,
  setStartingBalance: actions.setStartingBalance,
  paidAnotherWay: actions.paidAnotherWay,
  removeCashPayment: actions.removeCashPayment,
  deletePerson: actions.deletePerson,
  // "It's handled" on one loose flag.
  dismissLoose: actions.dismissLoose,
  // "It's handled" on a payback through a row the bank dropped.
  takeOffDropped: actions.takeOffDropped,
};

/**
 * Saves a change through its server action, then reads the page again from
 * the server (router.refresh): this sheet, and the layout's `readTab`, which
 * is read into the app's one store (`replace`), so a row's screen shows the change when
 * you go back. One read of everything per save. Every save says what it did, with Undo.
 */
export function useSave() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  // Until the saved screen has come back from the server, the sheet stays still: an edit made
  // in between would be lost when the new sheet arrives.
  const [reading, startReading] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);

  /**
   * Every save answers with what happened, in words when it didn't work (a failed request reads as the store's own
   * words). `errorHere`: the caller shows that next to what was tapped (the people picker's Add, a sheet on People),
   * so the notice doesn't say it a second time.
   */
  const send = async (run: () => Promise<ChangeResult>, words: string, errorHere = false, offerUndo = true): Promise<ChangeResult> => {
    setSaving(true);
    try {
      const result = await run();
      if (!result.ok) {
        if (!errorHere) setNotice({ text: result.error, error: true });
      } else {
        setNotice({ text: words, ...(result.entry && offerUndo ? { undo: result.entry.id } : {}) });
        startReading(() => router.refresh());
      }
      return result;
    } catch {
      // Signed out reads differently from a failed save (the store's own words).
      const why = await failed();
      const text = why.ok ? "That couldn't be saved. Try again" : why.error;
      if (!errorHere) setNotice({ text, error: true });
      return { ok: false, error: text };
    } finally {
      setSaving(false);
    }
  };

  /** `undo: false`: a save Undo can't put back (what's through a row the bank dropped), so the notice offers none. */
  const save = (change: Change, words: string, { errorHere = false, undo = true }: { errorHere?: boolean; undo?: boolean } = {}) => {
    const { kind, ...input } = change;
    const action = actionFor[kind] as ((input: unknown) => Promise<ChangeResult>) | undefined;
    return send(() => (action ? action(input) : Promise.resolve({ ok: false, error: "The sheets can't make that change" } as const)), words, errorHere, undo);
  };
  const undo = (entryId: string) => send(() => actions.undo(entryId), "Undone");

  // What a save did shows once the saved sheet is on screen, so it never describes a page still catching up.
  return { busy: saving || reading, notice: saving || reading ? null : notice, save, undo };
}

/** What a save did, with Undo. Errors read as what to do next. */
export function SaveNotice({ notice, onUndo }: { notice: Notice | null; onUndo: (entryId: string) => void }) {
  return (
    <div
      role="status"
      className={cn(
        "flex min-h-10 items-center justify-between gap-3 rounded-xl px-4 py-2",
        !notice && "sr-only",
        notice?.error ? "bg-destructive-soft text-destructive" : "bg-secondary",
      )}
    >
      <span>{notice?.text}</span>
      {notice?.undo && (
        <Button variant="ghost" size="sm" onClick={() => onUndo(notice.undo ?? "")} className="text-link">
          Undo
        </Button>
      )}
    </div>
  );
}
