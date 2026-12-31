"use client";

import Link from "next/link";

import { MerchantTile } from "@/components/avatar";
import { CategoryDot } from "@/components/category-dot";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { accountWords } from "@/lib/labels/state";
import { badgesOf, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * One row in a list: the merchant's logo (or its initial), who, which account,
 * its category, the amount and its badges. It opens the row's own screen;
 * reviewing new rows happens one card at a time, in To review (/review). An
 * answer from To review not saved yet (`unsaved`, what it does in words) is
 * a tag under it; the row shows what's saved until you save.
 */
export function RowItem({ view, href, selected, unsaved = null }: { view: RowView; href: string; selected: boolean; unsaved?: string | null }) {
  const { row, labels, category } = view;
  const counted = labels.type === "Spending" || labels.type === "Refund" || labels.type === "Income";
  // "Added by you · Cash" for a row you added: it's on no account.
  const detail = [accountWords(view.account, row) || "Unknown account", labels.type !== "Spending" ? labels.type : null].filter(Boolean);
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
            {row.venmoNote && <span className="font-normal text-muted-foreground"> · “{row.venmoNote}”</span>}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            <span className="truncate">{detail.join(" · ")}</span>
            {counted && (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex min-w-0 items-center gap-1">
                  <CategoryDot color={category?.color} />
                  <span className="truncate">
                    {category?.name ?? "No category"}
                  </span>
                </span>
              </>
            )}
          </span>
          {unsaved !== null && (
            <span data-testid="row-unsaved" className="flex min-w-0 items-center gap-1.5 text-caption font-medium text-attention">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-attention" />
              <span className="truncate">Not saved yet{unsaved ? `: ${unsaved}` : ""}</span>
            </span>
          )}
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
            {badgesOf(view).map((badge) => (
              <RowBadge key={badge.kind} badge={badge} />
            ))}
          </span>
        </span>
      </Link>
    </li>
  );
}
