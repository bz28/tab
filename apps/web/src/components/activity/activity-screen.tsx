"use client";

import { ChevronRight, GitCompareArrows, Search, SlidersHorizontal, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Chip, FiltersSheet } from "@/components/activity/filters-sheet";
import { RowItem } from "@/components/activity/row-item";
import { TieCard } from "@/components/activity/tie-card";
import { Term } from "@/components/info-tip";
import { PageHeader } from "@/components/page-header";
import { inputClass } from "@/components/sheet";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useTabState, useTabStore } from "@/lib/tab/store";
import {
  activeFilterCount,
  byDay,
  filterRows,
  filtersFrom,
  filtersToQuery,
  formatDay,
  noFilters,
  toReviewCount,
  views,
  type Filters,
} from "@/lib/tab/views";
import { cn } from "@/lib/utils";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * Every row, newest first, grouped by day. To review is one of its views,
 * with ✓ Looks right on each row; on a laptop, J and K move through the
 * list, Enter clears the row in To review (opens it elsewhere), O opens it
 * and S goes to its shares.
 */
export function ActivityScreen() {
  const state = useTabState();
  const store = useTabStore();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => filtersFrom(new URLSearchParams(params.toString())), [params]);
  // What's typed but not yet in the address. Once the address catches up (or changes from
  // outside: the Activity tab, Back), the box follows the address again.
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null && draft === filters.q) setDraft(null);
  const search = draft ?? filters.q;
  // The list follows what's typed right away, before the address does.
  const shown = useMemo(() => ({ ...filters, q: search }), [filters, search]);
  const query = filtersToQuery(shown);
  const rows = useMemo(() => filterRows(state, shown), [state, shown]);
  const groups = byDay(rows);
  const reviewCount = toReviewCount(state);
  const reviewing = filters.view === "review";
  const ties = filters.view === "all" || reviewing ? Object.keys(state.ties) : [];


  const [sheetOpen, setSheetOpen] = useState(false);
  const [picked, setSelected] = useState(-1);
  // The selection stays on the list as it shrinks (rows leave To review).
  const selected = Math.min(picked, rows.length - 1);
  const position = new Map(rows.map((v, i) => [v.row.id, i]));
  const [notice, setNotice] = useState<{ text: string; undo?: string | undefined } | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  // Search narrows the list as you type; the address catches up a moment later.
  // Every other change to the filters cancels that pending write, so it can't bring old filters back.
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(filters);
  useEffect(() => {
    latest.current = filters;
  }, [filters]);
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  const go = (next: Filters) => {
    clearTimeout(searchTimer.current);
    setDraft(next.q);
    // The newest filters asked for win, even before the address catches up.
    latest.current = next;
    setSelected(-1);
    router.replace(`${pathname}${filtersToQuery(next)}`, { scroll: false });
  };

  const onSearch = (q: string) => {
    setDraft(q);
    setSelected(-1);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => go({ ...latest.current, q }), 200);
  };

  const hrefOf = (rowId: string, hash = "") => `/activity/${encodeURIComponent(rowId)}${query}${hash}`;

  const looksRight = (rowId: string) => {
    const row = rows.find((v) => v.row.id === rowId);
    const outcome = store.change({ kind: "review", rowId });
    if (!outcome.ok) return setNotice({ text: outcome.error });
    setNotice({ text: `${row?.row.name ?? "Row"} looks right.`, undo: outcome.entry?.id });
  };

  // J/K/Enter/O/S on a laptop keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      const list = rows;
      const at = selected;
      const key = event.key.toLowerCase();
      if (key === "j" || key === "k") {
        event.preventDefault();
        const next = Math.max(0, Math.min(list.length - 1, at + (key === "j" ? 1 : -1)));
        setSelected(next);
        return;
      }
      const current = list[at];
      if (!current) return;
      // Enter on a button or link of its own (Filters, a ✓) does that thing, not ours.
      const onRow = event.target === document.body || (event.target instanceof HTMLElement && event.target.hasAttribute("data-row-link"));
      if (event.key === "Enter" && !onRow) return;
      if (event.key === "Enter" && reviewing) {
        event.preventDefault();
        if (!current.tie) looksRight(current.row.id);
      } else if (event.key === "Enter" || key === "o") {
        event.preventDefault();
        router.push(hrefOf(current.row.id));
      } else if (key === "s") {
        event.preventDefault();
        router.push(hrefOf(current.row.id, "#shares"));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // Keep the selected row focused and in view.
  useEffect(() => {
    if (selected < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-selected] [data-row-link]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }, [selected, rows]);

  const filterCount = activeFilterCount(filters);
  const anyFilter = filterCount > 0 || search.trim() !== "";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Activity" />

      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search rows</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search"
            className={cn(inputClass, "pl-9")}
          />
        </label>
        <Button variant="outline" onClick={() => setSheetOpen(true)} aria-label={`Filters${filterCount ? `, ${filterCount} on` : ""}`}>
          <SlidersHorizontal aria-hidden />
          <span className="hidden sm:inline">Filters</span>
          {filterCount > 0 && (
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[0.6875rem] text-primary-foreground tabular-nums">
              {filterCount}
            </span>
          )}
        </Button>
      </div>

      <div role="group" aria-label="Show" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 md:mx-0 md:px-0">
        {views.map((v) => (
          <Chip key={v.value} on={filters.view === v.value} onClick={() => go({ ...shown, view: v.value })}>
            {v.value === "review" ? (
              <>
                To review
                <span
                  className={cn(
                    "tabular-nums",
                    reviewCount > 0 && filters.view !== "review" && "text-attention",
                  )}
                >
                  {reviewCount}
                </span>
              </>
            ) : (
              v.label
            )}
          </Chip>
        ))}
      </div>

      {anyFilter ? (
        <div className="-mt-2 flex items-center justify-between text-caption text-muted-foreground">
          <span>{rows.length === 1 ? "1 row" : `${rows.length} rows`}</span>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 font-medium text-primary"
            onClick={() => {
              go({ ...noFilters, view: filters.view });
            }}
          >
            <X className="size-3.5" aria-hidden />
            Clear filters
          </button>
        </div>
      ) : null}

      <p role="status" className={cn("flex items-center justify-between gap-3 text-caption text-muted-foreground", !notice && "sr-only")}>
        <span>{notice?.text}</span>
        {notice?.undo && (
          <button
            type="button"
            className="h-8 rounded-md px-2 font-medium text-primary"
            onClick={() => {
              const outcome = store.undo(notice.undo!);
              setNotice({ text: outcome.ok ? "Undone." : outcome.error });
            }}
          >
            Undo
          </button>
        )}
      </p>

      {reviewing
        ? ties.map((id) => <TieCard key={id} rowId={id} onDone={(text) => setNotice({ text })} />)
        : ties.length > 0 && (
            <button
              type="button"
              onClick={() => {
                  go({ ...noFilters, view: "review" });
              }}
              className="flex items-center gap-3 rounded-xl border border-attention/30 bg-attention-soft/60 p-4 text-left transition-colors hover:bg-attention-soft"
            >
              <GitCompareArrows className="size-4 shrink-0 text-attention" aria-hidden />
              <span className="flex-1">
                <span className="font-medium">
                  {ties.length === 1 ? "1 bank row needs" : `${ties.length} bank rows need`} you to pick its match
                </span>
                <span className="block text-caption text-muted-foreground">Tab won&apos;t guess which payment is the same money.</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </button>
          )}

      {reviewing && reviewCount > 0 && (
        <p className="text-caption text-muted-foreground">
          Each row already counts as just yours, in the bank&apos;s category (marked ?). Tap ✓ when that looks right, or open it to change it.
        </p>
      )}

      {rows.length === 0 ? (
        reviewing && !anyFilter ? (
          <EmptyState title="All caught up">
            <p>
              Nothing in <Term name="toReview" />. New rows land here after each sync.
            </p>
          </EmptyState>
        ) : (
          <EmptyState title="No rows match">
            <p>Try another search, or clear the filters.</p>
          </EmptyState>
        )
      ) : (
        <ul ref={listRef} aria-label="Rows" className="flex flex-col gap-5">
          {groups.map((group, g) => {
            const firstBefore = group.rows[0]?.beforeTab && !groups[g - 1]?.rows[0]?.beforeTab;
            return (
              <li key={group.date} className="flex flex-col gap-2">
                {firstBefore && (
                  <p data-testid="before-tab-note" className="rounded-lg bg-secondary px-3 py-2 text-caption text-muted-foreground">
                    Before you connected on {formatDay(state.startDate)}: shown as the bank labeled them. You can still
                    open and change any of them.
                  </p>
                )}
                <h2 className="px-1 text-caption font-medium text-muted-foreground">{formatDay(group.date)}</h2>
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {group.rows.map((view) => {
                    const i = position.get(view.row.id) ?? -1;
                    return (
                      <RowItem
                        key={view.row.id}
                        view={view}
                        href={hrefOf(view.row.id)}
                        reviewing={reviewing}
                        selected={i === selected}
                        onLooksRight={() => {
                          setSelected(i);
                          looksRight(view.row.id);
                        }}
                      />
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      <p className="hidden text-center text-caption text-muted-foreground md:block">
        <Kbd>J</Kbd> <Kbd>K</Kbd> move · <Kbd>Enter</Kbd> {reviewing ? "looks right" : "open"} · <Kbd>O</Kbd> open ·{" "}
        <Kbd>S</Kbd> shares
      </p>

      <FiltersSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={shown}
        state={state}
        onApply={(next) => {
          setSheetOpen(false);
          // What's typed in search counts, even if it hasn't reached the address yet.
          go({ ...next, q: search });
        }}
      />
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-card px-1 font-sans text-[0.6875rem] font-medium">
      {children}
    </kbd>
  );
}
