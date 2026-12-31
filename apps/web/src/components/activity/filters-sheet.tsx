"use client";

import { useState } from "react";

import { Field, inputClass, Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import type { RowType } from "@tab/ledger";
import type { TabView } from "@/lib/server/labels/read";
import { activeCategories, filterRows, NO_CATEGORY, rowDate, type Filters } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

const types: RowType[] = ["Spending", "Income", "Transfer", "Payback", "Refund"];

const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

/** A month as a date range: "December", 2026-12-01 to 2026-12-31. */
function monthRange(year: number, month: number): { label: string; from: string; to: string } {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return { label: monthName.format(first), from: day(first), to: day(last) };
}

/** Quick ranges: all time, then the month of the newest row and the month before it. */
export function datePresets(newest: string | undefined): { label: string; from: string | null; to: string | null }[] {
  const all = { label: "All time", from: null, to: null };
  if (!newest) return [all];
  const [year, month] = newest.split("-").map(Number) as [number, number];
  return [all, monthRange(year, month), month === 1 ? monthRange(year - 1, 12) : monthRange(year, month - 1)];
}

/** Account, dates, type, category and person: edited here, applied on "Show". */
export function FiltersSheet({
  open,
  onOpenChange,
  filters,
  tab,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: Filters;
  tab: TabView;
  onApply: (filters: Filters) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Filters">
      {/* Keyed so each opening starts from the filters on screen. */}
      {open && <FiltersForm key="form" filters={filters} tab={tab} onApply={onApply} />}
    </Sheet>
  );
}

function FiltersForm({ filters, tab, onApply }: { filters: Filters; tab: TabView; onApply: (f: Filters) => void }) {
  const state = tab.state;
  const [draft, setDraft] = useState(filters);
  const set = (patch: Partial<Filters>) => setDraft((d) => ({ ...d, ...patch }));
  const count = filterRows(tab, draft).length;
  const categories = activeCategories(state);
  const tops = categories.filter((c) => !c.parentId);
  const presets = datePresets(state.ledger.rows.filter((r) => !r.removed).map(rowDate).sort().at(-1));

  return (
    <>
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-caption font-medium text-muted-foreground">Dates</legend>
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <Chip key={p.label} on={draft.from === p.from && draft.to === p.to} onClick={() => set({ from: p.from, to: p.to })}>
                {p.label}
              </Chip>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <Field label="From">
              <input
                type="date"
                className={inputClass}
                value={draft.from ?? ""}
                onChange={(e) => set({ from: e.target.value || null })}
              />
            </Field>
            <Field label="To">
              <input
                type="date"
                className={inputClass}
                value={draft.to ?? ""}
                onChange={(e) => set({ to: e.target.value || null })}
              />
            </Field>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-caption font-medium text-muted-foreground">Type</legend>
          <div className="flex flex-wrap gap-2">
            <Chip on={!draft.type} onClick={() => set({ type: null })}>
              Any
            </Chip>
            {types.map((t) => (
              <Chip key={t} on={draft.type === t} onClick={() => set({ type: t })}>
                {t}
              </Chip>
            ))}
          </div>
        </fieldset>

        <Field label="Account">
          <select className={inputClass} value={draft.account ?? ""} onChange={(e) => set({ account: e.target.value || null })}>
            <option value="">All accounts</option>
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.mask ? `${a.name} ··${a.mask}` : a.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Category">
          <select className={inputClass} value={draft.category ?? ""} onChange={(e) => set({ category: e.target.value || null })}>
            <option value="">Any category</option>
            <option value={NO_CATEGORY}>No category</option>
            {tops.map((top) => {
              const kids = categories.filter((c) => c.parentId === top.id);
              return kids.length === 0 ? (
                <option key={top.id} value={top.id}>
                  {top.name}
                </option>
              ) : (
                <optgroup key={top.id} label={top.name}>
                  <option value={top.id}>All of {top.name}</option>
                  {kids.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </Field>

        <Field label="Person">
          <select className={inputClass} value={draft.person ?? ""} onChange={(e) => set({ person: e.target.value || null })}>
            <option value="">Anyone</option>
            {state.ledger.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="ghost"
          onClick={() => set({ account: null, type: null, category: null, person: null, from: null, to: null })}
        >
          Clear
        </Button>
        <Button onClick={() => onApply(draft)}>{count === 1 ? "Show 1 payment" : `Show ${count} payments`}</Button>
      </div>
    </>
  );
}

export function Chip({
  on,
  onClick,
  children,
  className,
  ...rest
}: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string } & Omit<
  React.ComponentProps<"button">,
  "onClick"
>) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "tap inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-caption font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
        on ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-accent",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
