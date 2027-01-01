"use client";

import type { Cents } from "@tab/ledger";

import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import type { CustomSplit } from "@/lib/labels/custom-split";
import { gapWords } from "@/lib/labels/words";
import { cn } from "@/lib/utils";

/**
 * Under custom amounts, on the Split sheet and the review card alike: whether
 * they add up ("Adds up to $200.00 ✓"), or what's left to place, with "Put it
 * on me" to take it yourself, or how far over they go. Quiet help while you
 * type; once you've tried to save, the words turn red.
 */
export function SplitBalance({ row, split, tried, onPutOnMe }: { row: Cents; split: CustomSplit; tried: boolean; onPutOnMe: () => void }) {
  if (split.left === 0) {
    return (
      <p data-testid="split-balance" className="flex min-h-11 items-center justify-between gap-3 text-caption">
        <span className="text-muted-foreground">Adds up to</span>
        <span className="font-semibold">
          <Money cents={Math.abs(row)} /> ✓
        </span>
      </p>
    );
  }
  return (
    <div data-testid="split-balance" className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-caption">
      <span role={tried ? "alert" : undefined} className={cn("font-semibold text-pretty", tried ? "text-destructive" : "text-attention")}>
        {gapWords(split.left, split.left > 0)}
      </span>
      {split.left > 0 && (
        <Button variant="outline" size="sm" onClick={onPutOnMe}>
          Put it on me
        </Button>
      )}
    </div>
  );
}
