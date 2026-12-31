"use client";

import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";

import { CategoryDot } from "@/components/category-dot";
import { HistoryList } from "@/components/history-list";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { effectiveLabels } from "@tab/ledger";
import type { Category, TabState } from "@/lib/labels/state";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { bankWords } from "@/lib/labels/words";
import { activeCategories } from "@/lib/tab/views";

import { CategorySheet, paymentsWord } from "./category-sheet";

/** How many payments (rows) sit in each category, a parent counting its children's (removed rows don't count). */
function rowCounts(state: TabState): { own: Record<string, number>; total: Record<string, number> } {
  const own: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const row of state.ledger.rows) {
    if (row.removed) continue;
    const id = effectiveLabels(state.ledger, row).categoryId;
    if (!id) continue;
    own[id] = (own[id] ?? 0) + 1;
    counts[id] = (counts[id] ?? 0) + 1;
    // A parent's count includes the rows under it.
    const parent = state.categories.find((c) => c.id === id)?.parentId;
    if (parent) counts[parent] = (counts[parent] ?? 0) + 1;
  }
  return { own, total: counts };
}

/**
 * Your categories: create, rename, nest, color, merge and archive them, and
 * choose which of yours each of the bank's categories becomes.
 */
export function CategoryManager({ back = { href: "/accounts", label: "Accounts" } }: { back?: { href: string; label: string } }) {
  const { state } = useTabView();
  const store = useTabStore();
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [error, setError] = useState("");
  const { own, total: counts } = rowCounts(state);
  const active = activeCategories(state);
  const live = active.filter((c) => !c.archived);
  const archived = active.filter((c) => c.archived);
  const tops = live.filter((c) => !c.parentId);

  const item = (c: Category, nested: boolean) => (
    <li key={c.id}>
      <button
        type="button"
        data-testid="category-row"
        onClick={() => setEditing(c)}
        className={`flex min-h-12 w-full items-center gap-3 py-2 pr-4 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none ${nested ? "pl-9" : "pl-4"}`}
      >
        <CategoryDot color={c.color} className="size-2.5" />
        <span className={`flex-1 truncate ${nested ? "" : "font-medium"}`}>{c.name}</span>
        <span className="text-caption text-muted-foreground tabular-nums">{paymentsWord(counts[c.id] ?? 0)}</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Categories"
        back={back}
        action={
          <Button onClick={() => setEditing("new")}>
            <Plus aria-hidden />
            New
          </Button>
        }
      />

      {error && (
        <p role="alert" className="px-1 text-caption text-destructive">
          {error}
        </p>
      )}

      <ul aria-label="Your categories" className="divide-y overflow-hidden rounded-xl border bg-card">
        {tops.map((top) => [item(top, false), ...live.filter((c) => c.parentId === top.id).map((c) => item(c, true))])}
      </ul>

      {archived.length > 0 && (
        <section aria-labelledby="archived" className="flex flex-col gap-2">
          <h2 id="archived" className="px-1 text-caption font-medium text-muted-foreground">
            Archived: kept on their payments, gone from the picker
          </h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {archived.map((c) => (
              <li key={c.id} className="flex min-h-12 items-center gap-3 py-2 pr-2 pl-4">
                <CategoryDot color={c.color} className="size-2.5" />
                <span className="flex-1 truncate text-muted-foreground">{c.name}</span>
                <span className="text-caption text-muted-foreground tabular-nums">{paymentsWord(counts[c.id] ?? 0)}</span>
                <Button variant="ghost" size="sm" onClick={async () => {
                    const outcome = await store.change({ kind: "archiveCategory", id: c.id, archived: false });
                    setError(outcome.ok ? "" : outcome.error);
                  }}>
                  Bring back
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="from-bank" className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5 px-1">
          <h2 id="from-bank" className="text-title font-semibold">
            From your bank
          </h2>
          <p className="text-caption text-muted-foreground">
            New payments arrive in your category for the bank&apos;s. Payments already here keep theirs.
          </p>
        </div>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {Object.entries(state.bankMap).map(([name, id]) => (
            <li key={name} data-testid="bank-mapping" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">
              <span className="min-w-0 text-body">
                <span className="text-muted-foreground">Bank&apos;s</span> {bankWords(name)}
              </span>
              <label className="flex items-center gap-2">
                <span aria-hidden className="text-muted-foreground">→</span>
                <span className="sr-only">Bank&apos;s {bankWords(name)} becomes</span>
                <select
                  value={id ?? ""}
                  onChange={async (e) => {
                    const outcome = await store.change({ kind: "mapBankCategory", name, categoryId: e.target.value || null });
                    setError(outcome.ok ? "" : outcome.error);
                  }}
                  className="tap h-10 max-w-48 rounded-lg border border-input bg-card px-2 text-body outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                >
                  <option value="">No category</option>
                  {live.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `  ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="category-history" className="flex flex-col gap-2">
        <h2 id="category-history" className="px-1 text-caption font-medium text-muted-foreground">
          Recent changes
        </h2>
        <HistoryList
          only={(e) => e.patches.some((p) => p.slot.k === "category" || p.slot.k === "bankMap")}
          limit={6}
          empty="No changes to categories yet."
        />
      </section>

      <CategorySheet
        editing={editing}
        counts={own}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}
