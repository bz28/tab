"use client";

import { Check } from "lucide-react";

import { MerchantTile } from "@/components/avatar";
import { Money } from "@/components/money";
import { formatDay } from "@/lib/dates";
import type { RowLine } from "@/lib/labels/sheets";
import { cn } from "@/lib/utils";

/**
 * A plain list of rows to pick one from (Refund of which charge, Same money
 * as which row), newest first as the server sent them: no ranking, no
 * guessing. Tapping one picks it; the one picked now shows a check.
 */
export function PickRowList({
  label,
  rows,
  picked,
  year,
  onPick,
}: {
  label: string;
  rows: RowLine[];
  picked: string | null;
  year: string;
  onPick: (row: RowLine) => void;
}) {
  return (
    <ul aria-label={label} className="divide-y border-y">
      {rows.map((r) => {
        const on = r.id === picked;
        return (
          <li key={r.id}>
            <button
              type="button"
              data-testid="pick-row"
              aria-pressed={on}
              onClick={() => onPick(r)}
              className={cn("flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring", on && "bg-secondary")}
            >
              <MerchantTile name={r.name} logoUrl={r.logoUrl} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{r.name}</span>
                <span className="truncate text-caption text-muted-foreground">
                  {formatDay(r.date, year)}
                  {r.account && ` · ${r.account}`}
                  {on && " · picked"}
                </span>
              </span>
              <Money cents={r.amount} signed colorIn className="shrink-0 font-medium" />
              <Check className={cn("size-4 shrink-0 text-link", !on && "invisible")} aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
