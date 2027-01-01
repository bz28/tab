"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { inputClass } from "@/components/sheet";
import type { RefundChoices } from "@/lib/labels/lists";
import type { RowLine } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";

import { PickRowList } from "./pick-row-list";
import { SaveNotice, useSave } from "./use-change";

/**
 * "Refund of which charge?": money back from a purchase lowers that purchase,
 * and everyone's share of it, by the refund. Every charge it could be from, as
 * a plain list, newest first; tap one and it's saved (with Undo). Search
 * narrows a long list by name or amount. The list itself is `RefundList`, the
 * same one To review's money-in card shows (there a pick is a draft).
 */
export function RefundSheet({ choices, year }: { choices: RefundChoices; year: string }) {
  const { busy, notice, save, undo } = useSave();
  // Answered on the payment's screen before it came here: "They weren't in these" takes the shares its payback made off too.
  const takeShares = useSearchParams().get("take") === "shares";
  return (
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-4">
      <p className="text-muted-foreground">
        A refund lowers what its charge cost: your share and everyone else&apos;s drop by their part of {formatCents(choices.refund.amount)}.
      </p>
      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      <RefundList
        choices={choices}
        picked={choices.current}
        year={year}
        onPick={(charge) => {
          if (charge.id !== choices.current) void save({ kind: "refund", rowId: choices.refund.id, of: charge.id, ...(takeShares ? { takeShares: true } : {}) }, `Refund of ${charge.name}`);
        }}
      />
    </fieldset>
  );
}

/** The one list of charges a refund can be from (`refundChoices`), with search when it's long: the Refund sheet's and To review's. */
export function RefundList({
  choices,
  picked,
  year,
  onPick,
  noneHint = "If it isn't a refund, change its type on the row.",
}: {
  choices: RefundChoices;
  picked: string | null;
  year: string;
  onPick: (charge: RowLine) => void;
  /** With no charge to pick: where to go instead (the row's type on the sheet; Not a refund on a review card). */
  noneHint?: string;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase().replace(/^[-−+$]+/, "");
  const shown = needle ? choices.charges.filter((c) => `${c.name} ${formatCents(Math.abs(c.amount))}`.toLowerCase().includes(needle)) : choices.charges;
  if (choices.charges.length === 0) {
    return (
      <p className="rounded-xl border bg-card p-4 text-muted-foreground">
        No charge of {formatCents(choices.refund.amount)} or more from before this. {noneHint}
      </p>
    );
  }
  return (
    <>
      {choices.charges.length > 8 && (
        <input type="search" aria-label="Search charges" placeholder="Search charges" value={q} onChange={(e) => setQ(e.target.value)} className={inputClass} />
      )}
      {shown.length === 0 ? (
        <p className="px-1 text-muted-foreground">No charge matches “{q.trim()}”.</p>
      ) : (
        <PickRowList label="Charges" rows={shown} picked={picked} year={year} onPick={onPick} />
      )}
    </>
  );
}
