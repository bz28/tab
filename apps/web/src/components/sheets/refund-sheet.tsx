"use client";

import { useState } from "react";

import { inputClass } from "@/components/sheet";
import type { RefundChoices } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";

import { PickRowList } from "./pick-row-list";
import { SaveNotice, useSave } from "./use-change";

/**
 * "Refund of which charge?": money back from a purchase lowers that purchase,
 * and everyone's share of it, by the refund. Every charge it could be from, as
 * a plain list, newest first; tap one and it's saved (with Undo). Search
 * narrows a long list by name or amount.
 */
export function RefundSheet({ choices, year }: { choices: RefundChoices; year: string }) {
  const { busy, notice, save, undo } = useSave();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase().replace(/^[-−+$]+/, "");
  const shown = needle ? choices.charges.filter((c) => `${c.name} ${formatCents(Math.abs(c.amount))}`.toLowerCase().includes(needle)) : choices.charges;
  return (
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-4">
      <p className="text-muted-foreground">
        A refund lowers what its charge cost: your share and everyone else&apos;s drop by their part of {formatCents(choices.refund.amount)}.
      </p>
      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      {choices.charges.length === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
          No charge of {formatCents(choices.refund.amount)} or more from before this. If it isn&apos;t a refund, change its type on the row.
        </p>
      ) : (
        <>
          {choices.charges.length > 8 && (
            <input type="search" aria-label="Search charges" placeholder="Search charges" value={q} onChange={(e) => setQ(e.target.value)} className={inputClass} />
          )}
          {shown.length === 0 ? (
            <p className="px-1 text-muted-foreground">No charge matches “{q.trim()}”.</p>
          ) : (
            <PickRowList
              label="Charges"
              rows={shown}
              picked={choices.current}
              year={year}
              onPick={(charge) => {
                if (charge.id !== choices.current) void save({ kind: "refund", rowId: choices.refund.id, of: charge.id }, `Refund of ${charge.name}`);
              }}
            />
          )}
        </>
      )}
    </fieldset>
  );
}
