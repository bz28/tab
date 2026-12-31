"use client";

import type { PairChoices } from "@/lib/labels/sheets";
import { PAIR_BY_HAND_DAYS } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";

import { PickRowList } from "./pick-row-list";
import { SaveNotice, useSave } from "./use-change";

/**
 * "Same money as…": pair a transfer by hand with the row on your other
 * account that's the same money, so it counts once. Every row of the same
 * amount within a few days, as a plain list, newest first; tap one and it's
 * saved (with Undo).
 */
export function PairSheet({ screen, year }: { screen: PairChoices; year: string }) {
  const { busy, notice, save, undo } = useSave();
  const { row, choices, pairedWith } = screen;
  return (
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-4">
      <p className="text-muted-foreground">
        Pick the payment on your other account that&apos;s this same money. They&apos;ll count once, as a transfer between your accounts.
      </p>
      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      {pairedWith ? (
        <p data-testid="paired-with" className="rounded-xl border bg-card p-4">
          Paired with <span className="font-medium">{pairedWith.name}</span> ({formatCents(Math.abs(pairedWith.amount))}): they count once, as a
          transfer between your accounts.
        </p>
      ) : row.type !== "Transfer" ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
          This counts as {row.type}. Same money as… is for a transfer: make it a Transfer on its own screen first.
        </p>
      ) : choices.length === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
          No other payment of {formatCents(Math.abs(row.amount))} within {PAIR_BY_HAND_DAYS} days that isn&apos;t paired already.
        </p>
      ) : (
        <PickRowList
          label="Payments of the same amount"
          rows={choices.map((c) => c.row)}
          picked={null}
          year={year}
          onPick={(other) => {
            const choice = choices.find((c) => c.row.id === other.id);
            if (choice) void save({ kind: "pairTransfer", hiddenRowId: choice.hidden, countedRowId: choice.counted }, `Paired with ${other.name}`);
          }}
        />
      )}
    </fieldset>
  );
}
