"use client";

import Link from "next/link";

import type { RowChange } from "@/components/activity/row-sections";
import { ByRule } from "@/components/activity/row-item";
import { Button } from "@/components/ui/button";
import { ruleNoteWords } from "@/lib/tab/rule-words";
import type { RowView } from "@/lib/tab/views";

/**
 * Screen 4: a payment a payee rule answered says so on its own screen, above its type: which rule and what it made it,
 * and where it stands with To review (`ruleNoteWords`: it skipped it, something else still waits on it there, or it's
 * from before your start date), and the two ways out: Edit rule (the rule's page) and Not this time (this one payment
 * is yours from now on, as it was without the rule, and asks you like any payment).
 */
export function RuleNote({ view, back, onChange }: { view: RowView; back: string; onChange: RowChange }) {
  const rule = view.rule;
  if (!rule) return null;
  return (
    <div role="group" aria-label="Answered by your rule" data-testid="rule-note" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <p className="flex min-w-0 flex-wrap items-center gap-2">
        <ByRule />
        <span className="min-w-0 font-medium">
          {rule.payee} → {rule.to}
        </span>
      </p>
      <p className="text-caption text-muted-foreground">
        {ruleNoteWords(view)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href={`/accounts/rules/${encodeURIComponent(rule.id)}?back=${encodeURIComponent(back)}`}>Edit rule</Link>
        </Button>
        <Button variant="outline" onClick={() => void onChange({ kind: "notThisTime", rowId: view.row.id })}>
          Not this time
        </Button>
      </div>
    </div>
  );
}
