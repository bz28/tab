"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { RowNotice, useRowNotice } from "@/components/activity/row-sections";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { Field, inputClass } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { RULE_TYPES, type RowType } from "@tab/ledger";
import { formatCount } from "@/lib/counts";
import { formatDay } from "@/lib/dates";
import { accountWords } from "@/lib/labels/state";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { useThisYear } from "@/lib/tab/today";
import { activeCategories, rowById } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** "Leave as is": the rule doesn't set it. */
const LEAVE = "";
/** No category, said in a select's value. */
const NONE = "none";

/**
 * Screen 6: one rule. Its payee (fixed: a rule is for one payee), the account it's for, the type and category it
 * sets, the payments it answers now, Save and Delete. Both say so with Undo; deleting puts its payments back to
 * what they'd be without it, worked out as they're read.
 */
export function RulePage({ ruleId, back }: { ruleId: string; back: { href: string; label: string } }) {
  const thisYear = useThisYear();
  const tab = useTabView();
  const { state } = tab;
  const store = useTabStore();
  const { notice, change, undo } = useRowNotice(store);
  const rule = (tab.rules ?? []).find((r) => r.id === ruleId);
  const [seeing, setSeeing] = useState(false);
  // What you picked, over the rule as saved: an Undo (or any change read back) shows the rule as it is then.
  const saved = { accountId: rule?.accountId ?? null, type: rule?.type ?? LEAVE, category: rule?.categoryId === undefined ? LEAVE : (rule.categoryId ?? NONE) };
  const [picked, setPicked] = useState<{ for: string; accountId: string | null; type: string; category: string } | null>(null);
  const form = picked && picked.for === JSON.stringify(saved) ? picked : { for: JSON.stringify(saved), ...saved };
  const pick = (fields: Partial<typeof saved>) => setPicked({ ...form, ...fields });
  const { accountId, type, category } = form;

  if (!rule) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Rule" back={back} />
        <p data-testid="rule-gone" className="text-muted-foreground">
          This rule is gone: its payments are back to what they&apos;d be without it.{" "}
          <Link href="/accounts/rules" className="hit font-medium text-link">
            Your rules
          </Link>
        </p>
        <RowNotice notice={notice} onUndo={(id) => void undo(id)} />
      </div>
    );
  }

  const rows = (tab.ruleRows ?? []).flatMap((id) => {
    const view = rowById(tab, id);
    return view ? [view] : [];
  });
  const dates = rows.map((r) => r.date).sort();
  const categories = activeCategories(state).filter((c) => !c.archived);
  const tops = categories.filter((c) => !c.parentId);

  // Saved, the page shows the rule as it's saved from then on (an Undo included).
  const save = () =>
    void change({
      kind: "editRule",
      id: rule.id,
      accountId,
      sets: { type: (RULE_TYPES.find((t) => t === type) as RowType | undefined) ?? null, category: category === LEAVE ? null : { id: category === NONE ? null : category } },
    }).then((r) => r.ok && setPicked(null));

  return (
    <div className="flex flex-col gap-6 pb-24">
      <PageHeader title={rule.payee} back={back} />

      <div className="flex flex-col divide-y rounded-2xl border bg-card px-4">
        <div className="flex min-h-12 items-center justify-between gap-3 py-2">
          <span className="text-muted-foreground">Payee</span>
          <span data-testid="rule-payee" className="min-w-0 truncate text-right font-medium">
            {rule.payee}
          </span>
        </div>
        <div className="py-3">
          <Field label="Account">
            <select aria-label="Account" value={accountId ?? ""} onChange={(e) => pick({ accountId: e.target.value || null })} className={inputClass}>
              <option value="">Any account</option>
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {accountWords(a, {}, "short")} only
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="py-3">
          <Field label="Type">
            <select aria-label="Type" value={type} onChange={(e) => pick({ type: e.target.value })} className={inputClass}>
              <option value={LEAVE}>Leave as is</option>
              {RULE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="py-3">
          <Field label="Category">
            <select aria-label="Category" value={category} onChange={(e) => pick({ category: e.target.value })} className={inputClass}>
              <option value={LEAVE}>Leave as is</option>
              <option value={NONE}>No category</option>
              {tops.map((top) => [
                <option key={top.id} value={top.id}>
                  {top.name}
                </option>,
                ...categories
                  .filter((c) => c.parentId === top.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {`${top.name} › ${c.name}`}
                    </option>
                  )),
              ])}
            </select>
          </Field>
        </div>
      </div>

      <section aria-label="Payments it answers" className="rounded-2xl border bg-card">
        <button
          type="button"
          aria-expanded={seeing}
          onClick={() => setSeeing(!seeing)}
          disabled={rows.length === 0}
          className="tap flex w-full items-center justify-between gap-3 px-4 py-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <span className="flex min-w-0 flex-col">
            <span data-testid="rule-answers" className="font-medium tabular-nums">
              {rows.length === 0 ? "Answers no payments now" : `Applies to ${formatCount(rows.length)} ${rows.length === 1 ? "payment" : "payments"}`}
            </span>
            {dates.length > 0 && (
              <span className="text-caption text-muted-foreground tabular-nums">
                {dates[0] === dates.at(-1) ? formatDay(dates[0] ?? "", thisYear) : `${formatDay(dates[0] ?? "", thisYear)} – ${formatDay(dates.at(-1) ?? "", thisYear)}`}
              </span>
            )}
          </span>
          {rows.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-caption font-medium text-link">
              {seeing ? "Hide them" : "See them"}
              {seeing ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
            </span>
          )}
        </button>
        {seeing && (
          <ul data-testid="rule-payments" className="divide-y border-t">
            {rows.map((view) => (
              <li key={view.row.id}>
                <Link href={`/activity/${encodeURIComponent(view.row.id)}`} className="flex min-h-12 items-center gap-3 px-4 py-2 outline-none hover:bg-accent focus-visible:bg-accent">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{view.row.name}</span>
                    <span className="truncate text-caption text-muted-foreground">
                      {formatDay(view.date, thisYear)} · {view.labels.type}
                    </span>
                  </span>
                  <Money cents={view.row.amount} signed colorIn className="shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-col gap-2">
        <Button size="lg" onClick={save}>
          Save rule
        </Button>
        <Button size="lg" variant="outline" className={cn("text-destructive")} onClick={() => void change({ kind: "deleteRule", id: rule.id })}>
          Delete rule
        </Button>
        <p className="text-center text-caption text-muted-foreground">Deleting puts its payments back to what they&apos;d be without it. Undo works.</p>
      </div>

      <RowNotice notice={notice} onUndo={(id) => void undo(id)} />
    </div>
  );
}
