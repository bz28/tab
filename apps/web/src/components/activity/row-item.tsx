"use client";

import Link from "next/link";

import { MerchantTile } from "@/components/avatar";
import { CategoryDot } from "@/components/category-dot";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { kindOf, listBadges, shortAccountLabel, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * A row's line under its name in a list, the same in every list (Activity on a phone, Home's Recent): what it is
 * first (its category, with its type where the category doesn't say it: `kindOf`), then where the money was
 * (`shortAccountLabel`: "Chase ··4821"), then who it's split with. On a narrow screen the account gives way
 * first, so the category stays whole.
 */
export function RowFacts({ view, people, date, className }: { view: RowView; people?: string[]; date?: string | undefined; className?: string }) {
  const kind = kindOf(view);
  const account = shortAccountLabel(view);
  return (
    <span data-testid="row-facts" className={cn("flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground", className)}>
      {date && (
        <>
          <span data-testid="row-facts-date" className="shrink-0 tabular-nums">{date}</span>
          <span aria-hidden>·</span>
        </>
      )}
      <span data-testid="row-kind" className="inline-flex max-w-[65%] min-w-0 shrink-0 items-center gap-1">
        {kind.category && <CategoryDot color={kind.category.color} />}
        <span className="truncate">{[kind.type, kind.category?.name].filter(Boolean).join(" · ")}</span>
        {view.rule && <ByRule />}
      </span>
      <span aria-hidden>·</span>
      <span data-testid="row-account" className="min-w-0 truncate">
        {account}
      </span>
      {people && people.length > 0 && (
        <>
          <span aria-hidden>·</span>
          <span data-testid="row-people" className="min-w-0 shrink truncate">
            with {people.join(", ")}
          </span>
        </>
      )}
    </span>
  );
}

/** "by rule": a payee rule of yours answers this payment (`RowView.rule`), the same small tag in every list. */
export function ByRule({ className }: { className?: string }) {
  return (
    <span data-testid="by-rule" className={cn("inline-flex h-5 shrink-0 items-center rounded-full bg-secondary px-2 text-[0.6875rem] font-medium whitespace-nowrap text-muted-foreground", className)}>
      by rule
    </span>
  );
}

/**
 * One row in a list: the merchant's logo (or its initial), who, what it is and which account (`RowFacts`), the
 * amount and its badges. It opens the row's own screen; reviewing new rows happens one card at a time, in To
 * review (/review).
 */
export function RowItem({ view, href, selected }: { view: RowView; href: string; selected: boolean }) {
  const { row, labels } = view;
  return (
    <li data-testid="activity-row" data-row-id={row.id} data-selected={selected || undefined} className={cn("flex items-center bg-background", selected && "bg-accent")}>
      <Link
        href={href}
        data-row-link
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3 pr-1 pl-1 outline-none focus-visible:bg-accent",
          view.asBankLabeled && "text-muted-foreground",
        )}
      >
        <MerchantTile name={row.name} logoUrl={row.logoUrl} className={cn(view.asBankLabeled && "opacity-60")} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium">
            {row.name}
            {view.knownAs && <span className="font-normal text-muted-foreground"> → {view.knownAs}</span>}
            {row.venmoNote && <span className="font-normal text-muted-foreground"> · “{row.venmoNote}”</span>}
          </span>
          <RowFacts view={view} />
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <Money
            cents={row.amount}
            currency={row.currency}
            signed
            colorIn={!view.asBankLabeled}
            className={cn("font-medium", (labels.type === "Transfer" || view.asBankLabeled) && "text-muted-foreground")}
          />
          <span className="flex gap-1">
            {listBadges(view, { people: false }).map((badge) => (
              <RowBadge key={badge.kind} badge={badge} />
            ))}
          </span>
        </span>
      </Link>
    </li>
  );
}
