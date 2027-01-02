"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { formatCount } from "@/lib/counts";
import { formatDay } from "@/lib/dates";
import type { RulePreview, RuleSets } from "@/lib/labels/rules";
import { useTabStore } from "@/lib/tab/store";
import { useThisYear } from "@/lib/tab/today";

/** How many payments the preview shows before "+ N more". */
const FIRST = 5;

/**
 * Screen 2: what a rule would change before it's made. Each payment that changes (from → to), the ones you changed
 * yourself, which stay, and Apply, which makes the rule and goes back with "Rule made", with Undo.
 */
export function RulePreviewScreen({
  rowId,
  onlyAccount,
  sets,
  preview,
  back,
}: {
  rowId: string;
  onlyAccount: boolean;
  sets: RuleSets | null;
  preview: RulePreview | string;
  back: string;
}) {
  const thisYear = useThisYear();
  const store = useTabStore();
  const router = useRouter();
  const [all, setAll] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (typeof preview === "string" || !sets) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Rule preview" back={{ href: back, label: "Back" }} />
        <p role="alert" className="text-destructive">
          {typeof preview === "string" ? preview : "That isn't a rule Tab knows"}
        </p>
      </div>
    );
  }
  const shown = all ? preview.changes : preview.changes.slice(0, FIRST);
  const more = preview.changes.length - shown.length;
  const n = preview.changes.length;
  const title = `${preview.payee} → ${preview.sets.replace(/^(Type|Category) → /, "")}`;

  const apply = async () => {
    if (saving) return;
    setSaving(true);
    const result = await store.change({ kind: "makeRule", rowId, onlyAccount, sets, ...(preview.replaces ? { replace: true } : {}) });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    // Back where it came from (the payment's screen), saying "Rule made", with Undo.
    const q = new URLSearchParams(result.entry ? { done: result.entry.id, said: "rule" } : {});
    router.push(`${back}${back.includes("?") ? "&" : "?"}${q.toString()}`);
  };

  return (
    <div className="flex flex-col gap-6 pb-28">
      <PageHeader
        title={title}
        back={{ href: back, label: "Back" }}
        subtitle={preview.account ? `${preview.account} only` : undefined}
      />
      <p className="-mt-3 text-muted-foreground">
        {n === 0
          ? `Nothing changes now. New ${preview.payee} payments follow the rule.`
          : `${n === 1 ? "This one changes" : `These ${formatCount(n)} change`} now. New ${preview.payee} payments follow the rule.`}
      </p>

      {preview.replaces && (
        <p data-testid="rule-preview-replaces" className="rounded-xl bg-secondary px-4 py-3 text-caption">
          It replaces your rule: {preview.replaces}.
        </p>
      )}

      {n > 0 && (
        <section aria-label="Payments that change" className="rounded-2xl border bg-card">
          <ul data-testid="rule-preview-list" className="divide-y">
            {shown.map((line) => (
              <li key={line.rowId} data-testid="rule-preview-row" className="flex items-center gap-3 px-4 py-3">
                <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{line.name}</span>
                  <span className="truncate text-caption text-muted-foreground">
                    {formatDay(line.date, thisYear)} · {line.from} → {line.to}
                  </span>
                </span>
                <Money cents={line.amount} signed colorIn className="shrink-0 font-medium" />
              </li>
            ))}
          </ul>
          {more > 0 && (
            <button type="button" onClick={() => setAll(true)} className="tap w-full border-t px-4 py-3 text-left text-caption font-medium text-link outline-none focus-visible:ring-[3px] focus-visible:ring-ring">
              + {formatCount(more)} more
            </button>
          )}
        </section>
      )}

      {preview.kept.length > 0 && (
        <section aria-label="Payments you changed yourself" data-testid="rule-preview-kept" className="flex flex-col gap-1 rounded-2xl bg-secondary px-4 py-3">
          <p className="font-medium">
            {formatCount(preview.kept.length)} you changed yourself stay{preview.kept.length === 1 ? "s" : ""} as {preview.kept.length === 1 ? "it is" : "they are"}
          </p>
          <p className="text-caption text-muted-foreground">
            {preview.kept.map((k) => `${k.name} · ${formatDay(k.date, thisYear)} (${k.why})`).join(" · ")}
          </p>
        </section>
      )}

      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}

      <div className="fixed inset-x-0 bottom-[calc(var(--bottom-bars)+env(safe-area-inset-bottom))] z-30 mx-auto w-full max-w-md bg-background/92 px-4 py-3 backdrop-blur-md md:static md:mx-0 md:max-w-none md:bg-transparent md:p-0 md:backdrop-blur-none">
        <Button size="lg" className="w-full md:w-auto" onClick={() => void apply()}>
          {n === 0 ? `Make the rule` : `Apply to ${formatCount(n)} and new ones`}
        </Button>
      </div>
    </div>
  );
}
