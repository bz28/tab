import { AlertTriangle } from "lucide-react";

import { MerchantTile } from "@/components/avatar";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { formatDay } from "@/lib/dates";
import type { LooseLine, RowLine } from "@/lib/labels/sheets";
import { cn } from "@/lib/utils";

import { SheetLink } from "./sheet-link";

/** The row a sheet is about: who, how much, when and where. */
export function RowSummary({ row, year }: { row: RowLine; year: string }) {
  return (
    <div className="flex items-center gap-3">
      <MerchantTile name={row.name} logoUrl={row.logoUrl} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{row.name}</span>
        <span className="text-caption text-muted-foreground">
          {formatDay(row.date, year)}
          {row.account && ` · ${row.account}`}
        </span>
      </div>
      <div className="flex flex-col items-end gap-1">
        <Money
          cents={row.amount}
          signed
          colorIn
          className="text-title font-medium"
        />
        {row.pending && <RowBadge badge={{ kind: "pending" }} />}
      </div>
    </div>
  );
}

/** Something that came loose and waits for you, with the way to fix it. */
export function LooseCard({
  item,
  back,
  onHandled,
}: {
  item: LooseLine;
  back?: string;
  onHandled: (flag: LooseLine) => void;
}) {
  return (
    <div
      role="note"
      data-testid="loose"
      className="flex flex-col gap-2 rounded-2xl bg-attention-soft p-4"
    >
      <p className="flex gap-2 font-medium text-attention">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {item.words}
      </p>
      <p className="text-caption text-muted-foreground">{item.note}</p>
      <div className="flex flex-wrap gap-2">
        {item.relink && (
          <SheetLink
            href={`${item.relink}${back ? `?back=${encodeURIComponent(back)}` : ""}`}
            className="tap press inline-flex h-10 w-fit items-center rounded-full bg-primary px-4 font-semibold text-primary-foreground"
          >
            Relink it
          </SheetLink>
        )}
        {item.handled && (
          <button
            type="button"
            onClick={() => onHandled(item)}
            className="tap press inline-flex h-10 w-fit items-center rounded-full px-4 font-medium text-attention hover:bg-card"
          >
            It&apos;s handled
          </button>
        )}
      </div>
    </div>
  );
}

/** A small titled group on a sheet. */
export function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2 px-1">
        <h2 className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One choice among a few, as a row of segments (Even · Custom · Just me · Not mine). */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-secondary p-[3px]"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "tap h-10 rounded-[9px] px-2 text-caption transition-colors",
            value === o.value
              ? "bg-card font-semibold text-foreground shadow-xs"
              : "font-medium text-secondary-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A dollar amount to type, sized for thumbs, with tabular numbers. */
export function AmountInput({
  label,
  value,
  onChange,
  disabled,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <label
      className={cn(
        "tap flex h-10 w-28 shrink-0 items-center rounded-lg border border-input bg-card pl-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring",
        disabled && "opacity-50",
        invalid && "border-destructive",
      )}
    >
      <span className="text-muted-foreground" aria-hidden>
        $
      </span>
      <input
        aria-label={label}
        inputMode="decimal"
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
        // Its own size and color, whatever label it sits in: 16px on a phone (so iOS doesn't zoom), ink like any value you typed.
        className="h-full w-full min-w-0 bg-transparent pr-3 text-right text-base text-foreground tabular-nums outline-none md:text-body"
      />
    </label>
  );
}

/** The bottom bar: what Save would do, and Save. Sticks above the phone's tab bar. */
export function SaveBar({
  children,
  action,
}: {
  children?: React.ReactNode;
  action: React.ReactNode;
}) {
  return (
    <div className="sticky bottom-[calc(var(--bottom-bars)+1rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur in-data-sheet:bottom-0 in-data-sheet:-mx-5 in-data-sheet:px-5 md:bottom-0 md:mx-0 md:rounded-xl md:border lg:in-data-sheet:mx-0 lg:in-data-sheet:rounded-xl lg:in-data-sheet:border">
      {children ? <div className="min-w-0 flex-1 text-caption">{children}</div> : null}
      {/* Nothing to say: the action takes the whole bar. */}
      <div className={cn("flex", children ? "shrink-0" : "flex-1 [&>*]:flex-1")}>{action}</div>
    </div>
  );
}
