"use client";

import { useState } from "react";

import { Field, inputClass, Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import type { RowType } from "@tab/ledger";
import type { TabView } from "@/lib/tab/screen";
import { datePresets, presetFor } from "@/lib/tab/period";
import { useToday } from "@/lib/tab/today";
import { showWords, useActivityCount } from "@/components/activity/use-activity-count";
import { AmountInput } from "@/components/sheets/parts";
import { accountWords } from "@/lib/labels/state";
import { centsInput, parseCents } from "@/lib/money";
import { activeCategories, NO_CATEGORY, sorts, views, type AmountFilter, type Filters } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

const types: RowType[] = ["Spending", "Income", "Transfer", "Payback", "Refund"];

/** Dates, status, type, amount, account, category, person and the order: edited here, applied on "Show". */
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
  // The amount as typed, and whether it's at least or exactly that: the filter once it reads as an amount.
  const [amountIs, setAmountIs] = useState<AmountFilter["is"]>(filters.amount?.is ?? "atLeast");
  const [amountText, setAmountText] = useState(filters.amount ? centsInput(filters.amount.cents) : "");
  const [tried, setTried] = useState(false);
  const typed = amountText.trim() === "" ? null : parseCents(amountText);
  const amountWrong = amountText.trim() !== "" && typed === null;
  const withAmount: Filters = { ...draft, amount: typed === null ? null : { is: amountIs, cents: typed } };
  const count = useActivityCount(withAmount);
  const categories = activeCategories(state);
  const tops = categories.filter((c) => !c.parentId);

  return (
    <>
      <div className="flex flex-col gap-4">
        <DatesField from={draft.from} to={draft.to} onChange={(from, to) => set({ from, to })} />

        {/* The same choice as the chips over the list. */}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-caption font-medium text-muted-foreground">Status</legend>
          <div className="flex flex-wrap gap-2">
            {views.map((v) => (
              <Chip key={v.value} on={draft.view === v.value} onClick={() => set({ view: v.value })}>
                {v.value === "all" ? "Any" : v.label}
              </Chip>
            ))}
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

        {/* Either way the money went: "at least $50.00" finds a $50.00 payment in or out. */}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-caption font-medium text-muted-foreground">Amount</legend>
          <div className="flex flex-wrap items-center gap-2">
            <Chip on={amountIs === "atLeast"} onClick={() => setAmountIs("atLeast")}>
              At least
            </Chip>
            <Chip on={amountIs === "exactly"} onClick={() => setAmountIs("exactly")}>
              Exactly
            </Chip>
            <AmountInput label={amountIs === "atLeast" ? "At least this amount" : "Exactly this amount"} value={amountText} onChange={setAmountText} invalid={tried && amountWrong} />
          </div>
          {tried && amountWrong && (
            <p role="alert" className="text-caption text-destructive">
              Type an amount, like 25.00, or leave it empty for any amount.
            </p>
          )}
        </fieldset>

        <Field label="Account">
          <select className={inputClass} value={draft.account ?? ""} onChange={(e) => set({ account: e.target.value || null })}>
            <option value="">All accounts</option>
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {/* The shared name: "Chase Sapphire ··4821", and Venmo as just "Venmo". */}
                {accountWords(a, {}, "withMask")}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Category">
          <select className={inputClass} value={draft.category ?? ""} onChange={(e) => set({ category: e.target.value || null, own: false })}>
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

        {/* The order is yours to pick: newest first unless you ask for the biggest first. */}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-caption font-medium text-muted-foreground">Order</legend>
          <div className="flex flex-wrap gap-2">
            {sorts.map((o) => (
              <Chip key={o.value} on={draft.sort === o.value} onClick={() => set({ sort: o.value })}>
                {o.label}
              </Chip>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="ghost"
          onClick={() => {
            // Every filter this sheet shows goes; the order is how you're looking, and stays, and a Home number's own
            // rows (`counts`, `groups`), which the sheet doesn't show, stay what they were.
            set({ view: "all", type: null, account: null, category: null, own: false, person: null, from: null, to: null, amount: null });
            setAmountText("");
            setAmountIs("atLeast");
            setTried(false);
          }}
        >
          Clear
        </Button>
        <Button
          onClick={() => {
            // Never disabled: an amount that isn't one says so, next to it, once you try.
            if (amountWrong) return setTried(true);
            onApply(withAmount);
          }}
        >
          {showWords(count)}
        </Button>
      </div>
    </>
  );
}

/**
 * When: Any time, This week, Last week, Last 30 days, This month, Last month, This year, Last year (the weeks, months
 * and years are Home's own periods), or any days in the From and To boxes. Used by Filters and by Activity's date chip.
 */
export function DatesField({
  from,
  to,
  onChange,
  titled = false,
}: {
  from: string | null;
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
  /** Under a title that already says "Dates" (the date chip's sheet): its own heading is for screen readers only. */
  titled?: boolean;
}) {
  const today = useToday();
  const presets = [{ label: "Any time", from: null, to: null }, ...datePresets(today).map((p) => ({ label: p.label, from: p.period.from, to: p.period.to }))];
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className={titled ? "sr-only" : "mb-1.5 text-caption font-medium text-muted-foreground"}>Dates</legend>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          // One chip is on: the preset these days are named by (This month over Last 30 days on Nov 30).
          <Chip key={p.label} on={p.from === null ? !from && !to : presetFor(from, to, today)?.label === p.label} onClick={() => onChange(p.from, p.to)}>
            {p.label}
          </Chip>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <Field label="From">
          <input type="date" className={inputClass} value={from ?? ""} onChange={(e) => onChange(e.target.value || null, to)} />
        </Field>
        <Field label="To">
          <input type="date" className={inputClass} value={to ?? ""} onChange={(e) => onChange(from, e.target.value || null)} />
        </Field>
      </div>
    </fieldset>
  );
}

/** Activity's date chip, opened: just the dates, applied on "Show". */
export function DatesSheet({
  open,
  onOpenChange,
  filters,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: Filters;
  onApply: (dates: { from: string | null; to: string | null }) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Dates">
      {open && <DatesForm filters={filters} onApply={onApply} />}
    </Sheet>
  );
}

function DatesForm({ filters, onApply }: { filters: Filters; onApply: (dates: { from: string | null; to: string | null }) => void }) {
  const [dates, setDates] = useState({ from: filters.from, to: filters.to });
  const count = useActivityCount({ ...filters, ...dates });
  return (
    <>
      <DatesField titled from={dates.from} to={dates.to} onChange={(from, to) => setDates({ from, to })} />
      <div className="flex justify-end">
        <Button onClick={() => onApply(dates)}>{showWords(count)}</Button>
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
